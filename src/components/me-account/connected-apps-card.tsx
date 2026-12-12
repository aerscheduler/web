import { Bot, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { api, ApiError } from "@/lib/api";
import { formatDistanceToNow } from "date-fns";

type ConnectedApp = {
  id: number;
  appName: string;
  appUrl: string | null;
  organizationId: number | null;
  organizationName: string;
  connectedAt: string;
  lastUsedAt: string | null;
};

/**
 * AI apps (ChatGPT, Claude, Cursor...) this person connected to AerScheduler over MCP, and
 * the button that cuts one off. Disconnecting takes effect on the app's very next request.
 *
 * On Profile & account rather than Settings: a connection acts as one person, and every
 * role can make one, where Settings is the school's and is staff-only. Same card shape as
 * the Zoom and Google Calendar cards beside it.
 */
export function ConnectedAppsCard() {
  const qc = useQueryClient();
  const apps = useQuery({ queryKey: ["oauth-grants"], queryFn: () => api<ConnectedApp[]>("/oauth/grants") });
  const disconnect = useMutation({
    mutationFn: (id: number) => api(`/oauth/grants/${id}`, { method: "DELETE" }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["oauth-grants"] }),
  });

  async function onDisconnect(app: ConnectedApp) {
    try {
      await disconnect.mutateAsync(app.id);
      toast.success(`${app.appName} disconnected`);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : `Couldn't disconnect ${app.appName}`);
    }
  }

  const list = apps.data ?? [];

  return (
    <Card>
      <CardHeader className="flex-row items-start gap-3">
        <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-muted text-muted-foreground">
          <Bot className="size-5" />
        </span>
        <div className="min-w-0 flex-1">
          <CardTitle>Connected AI apps</CardTitle>
          <CardDescription className="mt-1">
            AI apps you connected to AerScheduler, such as ChatGPT or Claude. Each one can do what you can do in that
            organization or personal logbook, and nothing more.{" "}
            <a href="https://www.aerscheduler.com/docs/api/mcp" target="_blank" rel="noreferrer" className="font-medium text-foreground hover:text-primary">
              How to connect one
            </a>
          </CardDescription>
        </div>
      </CardHeader>
      <CardContent>
        {apps.isLoading ? (
          <p className="text-sm text-muted-foreground">Loading…</p>
        ) : list.length === 0 ? (
          <p className="text-sm text-muted-foreground">None connected.</p>
        ) : (
          <ul className="divide-y divide-border">
            {list.map((app) => (
              <li key={app.id} className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">{app.appName}</p>
                  <p className="text-xs text-muted-foreground">
                    {app.organizationName} · connected {formatDistanceToNow(new Date(app.connectedAt), { addSuffix: true })}
                    {app.lastUsedAt ? ` · last used ${formatDistanceToNow(new Date(app.lastUsedAt), { addSuffix: true })}` : ""}
                  </p>
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => void onDisconnect(app)}
                  disabled={disconnect.isPending && disconnect.variables === app.id}
                >
                  {disconnect.isPending && disconnect.variables === app.id && <Loader2 className="size-4 animate-spin" />}
                  Disconnect
                </Button>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
