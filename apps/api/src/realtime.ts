export interface Client {
  userId: string;
  role: string;
  orgId: string | null;
  send: (data: string) => void;
  close: () => void;
}

// shortcut: in-process fan-out for one instance. Use Postgres LISTEN/NOTIFY when there are several.
export function createHub() {
  const clients = new Set<Client>();
  return {
    add(client: Client) {
      clients.add(client);
      return () => void clients.delete(client);
    },
    /** Sends ids and status only. Clients refetch through REST, where RLS decides what they see. */
    signalChanged(event: { id: string; status: string; reporterId: string; created?: boolean }) {
      const data = JSON.stringify({ type: event.created ? 'signal.new' : 'signal.updated', id: event.id, status: event.status });
      for (const c of clients) if (c.orgId || c.role === 'super_admin' || c.userId === event.reporterId) c.send(data);
    },
    disconnectOrg(orgId: string) {
      for (const c of clients) if (c.orgId === orgId) c.close();
    }
  };
}

export type Hub = ReturnType<typeof createHub>;
