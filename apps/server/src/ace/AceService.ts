/**
 * The ACE workspace's bridge to ace-api. The user's `ace_live_` key and the Kong gateway key stay
 * in the server secret store; clients name an allowlisted operation (see aceRoutes.ts) and get
 * ace-api's unwrapped data back.
 */
import * as Config from "effect/Config";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Schedule from "effect/Schedule";
import * as Schema from "effect/Schema";
import { FetchHttpClient, HttpClient, HttpClientRequest } from "effect/http";
import {
  AceRequestError,
  type AceReadInput,
  type AceSetConfigInput,
  type AceStatus,
  type AceWriteInput,
} from "@t3tools/contracts";

import * as ServerSecretStore from "../auth/ServerSecretStore.ts";
import {
  ACE_READ_ROUTES,
  ACE_WRITE_ROUTES,
  buildAceUrl,
  readAceErrorBody,
  slimAceRead,
  unwrapAceBody,
  validateAceUrl,
  type AceRoute,
} from "./aceRoutes.ts";

interface AceConfig {
  readonly baseUrl: string;
  readonly webUrl: string | null;
  readonly apiKey: string;
  readonly gatewayApiKey: string | null;
}

const SECRET_NAME = "ace-config";
const REQUEST_TIMEOUT_MS = 30_000;

const encoder = new TextEncoder();
const StoredConfig = Schema.Struct({
  baseUrl: Schema.String,
  webUrl: Schema.NullOr(Schema.String),
  apiKey: Schema.String,
  gatewayApiKey: Schema.NullOr(Schema.String),
});
const StoredConfigJson = Schema.fromJsonString(StoredConfig);
const encodeConfig = Schema.encodeEffect(StoredConfigJson);
const decodeConfig = Schema.decodeUnknownEffect(StoredConfigJson);
const decoder = new TextDecoder();

const aceError = (
  reason: AceRequestError["reason"],
  detail: string,
  status: number | null = null,
  incompleteTaskCount: number | null = null,
) =>
  new AceRequestError({
    reason,
    detail,
    status,
    ...(incompleteTaskCount === null ? {} : { incompleteTaskCount }),
  });

const isRetryable = (error: AceRequestError) =>
  error.reason === "network" || (error.reason === "upstream" && error.status !== null);

export class AceService extends Context.Service<
  AceService,
  {
    readonly status: Effect.Effect<AceStatus>;
    readonly setConfig: (input: AceSetConfigInput) => Effect.Effect<AceStatus, AceRequestError>;
    readonly clearConfig: Effect.Effect<AceStatus, AceRequestError>;
    readonly read: (input: AceReadInput) => Effect.Effect<unknown, AceRequestError>;
    readonly write: (input: AceWriteInput) => Effect.Effect<unknown, AceRequestError>;
  }
>()("t3/ace/AceService") {}

const make = Effect.gen(function* () {
  const secrets = yield* ServerSecretStore.ServerSecretStore;
  const http = yield* HttpClient.HttpClient;
  const env = {
    baseUrl: Option.getOrNull(yield* Config.String("ACE_BASE_URL").pipe(Config.option)),
    apiKey: Option.getOrNull(yield* Config.String("ACE_API_KEY").pipe(Config.option)),
    gatewayApiKey: Option.getOrNull(
      yield* Config.String("ACE_GATEWAY_API_KEY").pipe(Config.option),
    ),
    webUrl: Option.getOrNull(yield* Config.String("ACE_WEB_URL").pipe(Config.option)),
  };
  const envConfig: AceConfig | null =
    env.baseUrl && env.apiKey
      ? {
          baseUrl: env.baseUrl.trim(),
          apiKey: env.apiKey.trim(),
          gatewayApiKey: env.gatewayApiKey?.trim() || null,
          webUrl: env.webUrl?.trim() || null,
        }
      : null;

  const readSaved = secrets.get(SECRET_NAME).pipe(
    Effect.mapError(() => aceError("invalid-config", "The saved ACE settings could not be read.")),
    Effect.flatMap((stored) =>
      Option.isNone(stored)
        ? Effect.succeed<AceConfig | null>(null)
        : decodeConfig(decoder.decode(stored.value)).pipe(
            Effect.orElseSucceed((): AceConfig | null => null),
          ),
    ),
  );

  const current = readSaved.pipe(
    Effect.map((saved) =>
      saved !== null
        ? { config: saved, source: "settings" as const }
        : envConfig !== null
          ? { config: envConfig, source: "env" as const }
          : { config: null, source: "none" as const },
    ),
  );

  const requireConfig = current.pipe(
    Effect.flatMap(({ config }) =>
      config === null
        ? Effect.fail(
            aceError("not-configured", "ACE is not connected. Add your ACE API key first."),
          )
        : Effect.succeed(config),
    ),
  );

  const send = (
    config: AceConfig,
    route: AceRoute,
    params: Readonly<Record<string, string>>,
    body: unknown,
  ): Effect.Effect<unknown, AceRequestError> => {
    const url = buildAceUrl(config.baseUrl, route, params);
    if (url === null)
      return Effect.fail(aceError("invalid-request", "The ACE request is missing an id."));
    let request = HttpClientRequest.make(route.method)(url).pipe(
      HttpClientRequest.acceptJson,
      HttpClientRequest.bearerToken(config.apiKey),
    );
    if (config.gatewayApiKey)
      request = HttpClientRequest.setHeader(request, "api-key", config.gatewayApiKey);
    if (route.method !== "GET" && route.method !== "DELETE" && body !== undefined)
      request = HttpClientRequest.bodyJsonUnsafe(request, body);
    return http.execute(request).pipe(
      // A redirect could carry the key to another origin.
      Effect.provideService(FetchHttpClient.RequestInit, { redirect: "error" }),
      Effect.provideService(HttpClient.TracerPropagationEnabled, false),
      Effect.timeout(REQUEST_TIMEOUT_MS),
      Effect.mapError(() => aceError("network", "ACE could not be reached.")),
      Effect.flatMap((response) => {
        const type = response.headers["content-type"] ?? "";
        return (
          type.includes("json")
            ? response.json.pipe(Effect.orElseSucceed((): unknown => null))
            : Effect.succeed<unknown>(null)
        ).pipe(
          Effect.map((json) => ({
            status: response.status,
            html: type.includes("text/html"),
            json,
          })),
        );
      }),
      Effect.flatMap(({ status, html, json }) => {
        if (html)
          return Effect.fail(
            aceError("bad-gateway", "The ACE gateway returned a web page instead of data.", status),
          );
        if (status >= 200 && status < 300) return Effect.succeed(unwrapAceBody(json));
        const { message, incompleteTaskCount } = readAceErrorBody(json);
        if (status === 401)
          return Effect.fail(
            aceError("unauthorized", "The ACE API key is invalid or expired.", status),
          );
        if (status === 403)
          return Effect.fail(
            aceError("forbidden", message ?? "You do not have access to this ACE product.", status),
          );
        if (status === 404)
          return Effect.fail(
            aceError("not-found", message ?? "ACE could not find that item.", status),
          );
        if (status === 429 || status >= 500)
          return Effect.fail(
            aceError("upstream", message ?? `ace-api answered HTTP ${status}.`, status),
          );
        return Effect.fail(
          aceError(
            "rejected",
            message ?? `ace-api rejected the request (HTTP ${status}).`,
            status,
            incompleteTaskCount,
          ),
        );
      }),
    );
  };

  const fetchUser = (config: AceConfig) =>
    send(config, ACE_READ_ROUTES.whoami, {}, undefined).pipe(
      Effect.flatMap((data) => {
        const user =
          data !== null && typeof data === "object" ? (data as Record<string, unknown>).user : null;
        const record =
          user !== null && typeof user === "object" ? (user as Record<string, unknown>) : null;
        const id = record?.userId ?? record?.id;
        return typeof id === "string"
          ? Effect.succeed({
              id,
              name: typeof record?.name === "string" ? record.name : id,
              email: typeof record?.email === "string" ? record.email : null,
            })
          : Effect.fail(aceError("upstream", "ace-api returned no user."));
      }),
    );

  const statusOf = (config: AceConfig | null, source: AceStatus["source"]) => {
    if (config === null)
      return Effect.succeed<AceStatus>({
        configured: false,
        source,
        baseUrl: null,
        webUrl: null,
        keyLastFour: null,
        gatewayKeyConfigured: false,
        user: null,
        error: null,
      });
    const base = {
      configured: true,
      source,
      baseUrl: config.baseUrl,
      webUrl: config.webUrl,
      keyLastFour: config.apiKey.slice(-4),
      gatewayKeyConfigured: config.gatewayApiKey !== null,
    };
    return fetchUser(config).pipe(
      Effect.map((user): AceStatus => ({ ...base, user, error: null })),
      Effect.catch((error) =>
        Effect.succeed<AceStatus>({ ...base, user: null, error: error.detail }),
      ),
    );
  };

  const status: AceService["Service"]["status"] = current.pipe(
    Effect.flatMap(({ config, source }) => statusOf(config, source)),
    Effect.catch((error) =>
      Effect.succeed<AceStatus>({
        configured: false,
        source: "none",
        baseUrl: null,
        webUrl: null,
        keyLastFour: null,
        gatewayKeyConfigured: false,
        user: null,
        error: error.detail,
      }),
    ),
    Effect.withSpan("AceService.status"),
  );

  const setConfig = Effect.fn("AceService.setConfig")(function* (input: AceSetConfigInput) {
    const saved = yield* readSaved;
    const baseUrl = validateAceUrl(input.baseUrl);
    if (baseUrl === null)
      return yield* aceError(
        "invalid-config",
        "The ACE API URL must use https:// (http:// only for local or private hosts).",
      );
    const apiKey = input.apiKey ?? saved?.apiKey ?? null;
    if (apiKey === null || !/^(ace|accel)_live_.{8,}$/.test(apiKey))
      return yield* aceError("invalid-config", "Enter an ACE API key that starts with ace_live_.");
    const webUrlInput = input.webUrl === undefined ? (saved?.webUrl ?? null) : input.webUrl;
    const webUrl =
      webUrlInput === null || webUrlInput.trim() === "" ? null : validateAceUrl(webUrlInput);
    if (webUrlInput !== null && webUrlInput.trim() !== "" && webUrl === null)
      return yield* aceError("invalid-config", "The ACE web URL must use https://.");
    const config: AceConfig = {
      baseUrl,
      webUrl,
      apiKey,
      gatewayApiKey:
        input.gatewayApiKey === undefined ? (saved?.gatewayApiKey ?? null) : input.gatewayApiKey,
    };
    yield* fetchUser(config);
    const serialized = yield* encodeConfig(config).pipe(
      Effect.mapError(() => aceError("invalid-config", "The ACE settings could not be saved.")),
    );
    yield* secrets
      .set(SECRET_NAME, encoder.encode(serialized))
      .pipe(
        Effect.mapError(() => aceError("invalid-config", "The ACE settings could not be saved.")),
      );
    return yield* statusOf(config, "settings");
  });

  const clearConfig: AceService["Service"]["clearConfig"] = secrets.remove(SECRET_NAME).pipe(
    Effect.mapError(() => aceError("invalid-config", "The ACE settings could not be removed.")),
    Effect.andThen(status),
  );

  const read = (input: AceReadInput) =>
    requireConfig.pipe(
      Effect.flatMap((config) =>
        send(config, ACE_READ_ROUTES[input.op], input.params, undefined).pipe(
          Effect.retry({
            times: 2,
            schedule: Schedule.exponential("400 millis"),
            while: isRetryable,
          }),
        ),
      ),
      Effect.map((data) => slimAceRead(input.op, data)),
      Effect.withSpan("AceService.read", { attributes: { "ace.op": input.op } }),
    );

  const write = (input: AceWriteInput) =>
    requireConfig.pipe(
      Effect.flatMap((config) =>
        send(config, ACE_WRITE_ROUTES[input.op], input.params, input.body),
      ),
      Effect.withSpan("AceService.write", { attributes: { "ace.op": input.op } }),
    );

  return AceService.of({ status, setConfig, clearConfig, read, write });
});

export const layer = Layer.effect(AceService, make).pipe(Layer.provide(FetchHttpClient.layer));
