import { createFileRoute } from "@tanstack/react-router";

import { AcePage } from "../components/ace/AcePage";
import { validateAceSearch } from "../components/ace/aceSearch";

export const Route = createFileRoute("/_chat/ace")({
  validateSearch: validateAceSearch,
  component: AcePage,
});
