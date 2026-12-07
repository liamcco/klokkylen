import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocation, useRouter } from "@tanstack/react-router";
import { Alert, AlertTitle } from "~/shared/ui/alert";
import { Button } from "~/shared/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "~/shared/ui/card";
import { hubSignInHref, signInLocally, signInMethodsQuery, sessionQuery } from "./api";

export function SignInPage() {
  const location = useLocation();
  const router = useRouter();
  const methods = useQuery(signInMethodsQuery);
  const queryClient = useQueryClient();
  const local = useMutation({
    mutationFn: signInLocally,
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: sessionQuery.queryKey });
      await router.invalidate();
      if (returnTo !== location.href) await router.history.push(returnTo);
    },
  });
  const search = new URLSearchParams(location.searchStr);
  const hubFailed = search.get("hub") === "failed";
  const returnTo = search.get("returnTo") ?? (hubFailed ? "/" : location.href);

  return (
    <Card className="mx-auto max-w-md">
      <CardHeader>
        <CardTitle><h1>Klokkylen</h1></CardTitle>
        <CardDescription>Logga in med ditt CSK Hub-konto för att se vad som finns i kylen.</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-3">
        {hubFailed && (
          <Alert variant="destructive"><AlertTitle>Inloggningen med CSK Hub misslyckades. Försök igen.</AlertTitle></Alert>
        )}
        {methods.isError && <Alert variant="destructive"><AlertTitle>{methods.error.message}</AlertTitle></Alert>}
        {local.isError && <Alert variant="destructive"><AlertTitle>{local.error.message}</AlertTitle></Alert>}
        {methods.data?.hub && (
          <Button nativeButton={false} render={<a href={hubSignInHref(returnTo)} />}>Logga in med CSK Hub</Button>
        )}
        {methods.data?.local && (
          <div role="group" aria-label="Lokal inloggning" className="grid gap-2 sm:grid-cols-2">
            <Button variant="outline" disabled={local.isPending} onClick={() => local.mutate("admin")}>
              Lokal admin
            </Button>
            <Button variant="outline" disabled={local.isPending} onClick={() => local.mutate("member")}>
              Lokal medlem
            </Button>
          </div>
        )}
        {methods.data && !methods.data.hub && !methods.data.local && (
          <p className="text-muted-foreground">Inloggning med CSK Hub är inte konfigurerad.</p>
        )}
      </CardContent>
    </Card>
  );
}
