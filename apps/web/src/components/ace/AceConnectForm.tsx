import { useAtomValue } from "@effect/atom-react";
import { squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import type { AceStatus, EnvironmentId } from "@t3tools/contracts";
import { T, useGT } from "gt-react";
import { useState } from "react";

import { aceEnvironment } from "../../state/ace";
import { useAtomCommand } from "../../state/use-atom-command";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Label } from "../ui/label";

const DEFAULT_BASE_URL = "https://apigw.dexagroup.com/ace";

/** Connects the server to ACE: base URL, the user's API key and the Kong gateway key. */
export function AceConnectForm({
  environmentId,
  status,
  onSaved,
}: {
  readonly environmentId: EnvironmentId;
  readonly status: AceStatus | null;
  readonly onSaved: () => void;
}) {
  const gt = useGT();
  const canEdit = useAtomValue(aceEnvironment.setConfig.permissionAtom(environmentId));
  const setConfig = useAtomCommand(aceEnvironment.setConfig, { reportFailure: false });
  const clearConfig = useAtomCommand(aceEnvironment.clearConfig, { reportFailure: false });
  const [baseUrl, setBaseUrl] = useState(status?.baseUrl ?? DEFAULT_BASE_URL);
  const [webUrl, setWebUrl] = useState(status?.webUrl ?? "");
  const [apiKey, setApiKey] = useState("");
  const [gatewayKey, setGatewayKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async () => {
    setBusy(true);
    setError(null);
    const result = await setConfig({
      environmentId,
      input: {
        baseUrl: baseUrl.trim(),
        webUrl: webUrl.trim() === "" ? null : webUrl.trim(),
        ...(apiKey.trim() ? { apiKey: apiKey.trim() } : {}),
        ...(gatewayKey.trim() ? { gatewayApiKey: gatewayKey.trim() } : {}),
      },
    });
    setBusy(false);
    if (result._tag === "Success") {
      setApiKey("");
      setGatewayKey("");
      onSaved();
      return;
    }
    const failure = squashAtomCommandFailure(result);
    setError(failure instanceof Error ? failure.message : gt`Could not connect to ACE.`);
  };

  const disconnect = async () => {
    setBusy(true);
    const result = await clearConfig({ environmentId, input: {} });
    setBusy(false);
    if (result._tag === "Success") onSaved();
  };

  return (
    <form
      className="grid w-full max-w-lg gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <fieldset disabled={!canEdit || busy} className="grid gap-4">
        <div className="grid gap-1.5">
          <Label htmlFor="ace-base-url">
            <T>ACE API URL</T>
          </Label>
          <Input
            id="ace-base-url"
            value={baseUrl}
            onChange={(event) => setBaseUrl(event.target.value)}
            placeholder={DEFAULT_BASE_URL}
            autoComplete="off"
          />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="ace-api-key">
            <T>Personal API key</T>
          </Label>
          <Input
            id="ace-api-key"
            type="password"
            value={apiKey}
            onChange={(event) => setApiKey(event.target.value)}
            placeholder={
              status?.keyLastFour ? gt`Saved key …${{ last: status.keyLastFour }}` : "ace_live_…"
            }
            autoComplete="off"
          />
          <p className="text-xs text-muted-foreground">
            <T>Create one in ACE under Settings → API Keys. It is stored on the server only.</T>
          </p>
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="ace-gateway-key">
            <T>Gateway key (Kong)</T>
          </Label>
          <Input
            id="ace-gateway-key"
            type="password"
            value={gatewayKey}
            onChange={(event) => setGatewayKey(event.target.value)}
            placeholder={
              status?.gatewayKeyConfigured ? gt`Saved` : gt`Required for apigw.dexagroup.com`
            }
            autoComplete="off"
          />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="ace-web-url">
            <T>ACE web URL (optional)</T>
          </Label>
          <Input
            id="ace-web-url"
            value={webUrl}
            onChange={(event) => setWebUrl(event.target.value)}
            placeholder="https://ace.example.com"
            autoComplete="off"
          />
          <p className="text-xs text-muted-foreground">
            <T>Used for the "Open in ACE" links.</T>
          </p>
        </div>
      </fieldset>
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
      {!canEdit ? (
        <p className="text-sm text-muted-foreground">
          <T>Your access to this environment cannot change its settings.</T>
        </p>
      ) : null}
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" size="sm" disabled={!canEdit || busy}>
          {status?.configured ? <T>Save and test connection</T> : <T>Connect ACE</T>}
        </Button>
        {status?.source === "settings" ? (
          <Button
            type="button"
            size="sm"
            variant="ghost-destructive"
            disabled={!canEdit || busy}
            onClick={() => void disconnect()}
          >
            <T>Disconnect</T>
          </Button>
        ) : null}
      </div>
    </form>
  );
}
