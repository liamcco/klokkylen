import { useQuery } from "@tanstack/react-query";
import { Alert, AlertTitle } from "~/shared/ui/alert";
import { buttonVariants } from "~/shared/ui/button";
import { hubSignInHref, sessionQuery } from "./api";

export function DraftRenewal() {
  const { data: session } = useQuery(sessionQuery);
  if (!session?.renewalRequired) return null;

  return <Alert className="mb-4">
    <AlertTitle>Förnya din CSK Hub-inloggning och återvänd sedan hit för att spara.</AlertTitle>
    <a href={hubSignInHref("/")} target="_blank" rel="noreferrer"
      className={buttonVariants({ variant: "link", className: "w-fit px-0" })}>
      Förnya i en ny flik
    </a>
  </Alert>;
}
