"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { apiWithMeta, api } from "@/lib/api";
import { fmtWhen } from "@/lib/format";
import { notificationTarget as target, type NotificationItem as Item } from "@/lib/notifications";
import { Badge, Button, Card, EmptyState, PageHeader } from "@/components/ui";

/** The full inbox (the bell in the header shows the latest few). */
export default function NotificationsPage() {
  const [items, setItems] = useState<Item[] | null>(null);
  const [unread, setUnread] = useState(0);
  const load = useCallback(() => apiWithMeta<Item[], { unread: number }>("GET", "/me/notifications").then((r) => { setItems(r.data); setUnread(r.meta.unread); }, () => setItems([])), []);
  useEffect(() => {
    load();
  }, [load]);

  return (
    <section className="flex max-w-3xl flex-col gap-5">
      <PageHeader title="Notifications" sub={unread ? `${unread} unread` : "You are all caught up"} action={unread ? <Button variant="ghost" onClick={async () => { await api("POST", "/me/notifications/read"); load(); }}>Mark all read</Button> : undefined} />
      {items?.length === 0 && <EmptyState icon="bell" title="Nothing Here Yet">Ride requests, chat messages, issue updates and announcements show up here.</EmptyState>}
      <div className="flex flex-col gap-3">
        {items?.map((n) => {
          const to = target(n);
          const body = (
            <Card className={`flex flex-col gap-1 ${n.read ? "" : "border-l-4 border-l-lime"}`}>
              <div className="flex items-center gap-2">
                <span className="font-extrabold">{n.title}</span>
                {!n.read && <Badge tone="lime">new</Badge>}
                <span className="ml-auto text-xs text-muted">{fmtWhen(n.createdAt)}</span>
                {to && <span aria-hidden="true" className="text-muted">→</span>}
              </div>
              <p className="whitespace-pre-line text-sm text-muted">{n.body}</p>
            </Card>
          );
          // Opening one marks just that one read.
          return to ? <Link key={n.id} href={to} onClick={() => { if (!n.read) void api("POST", `/me/notifications/${n.id}/read`).catch(() => undefined); }} className="block transition-transform hover:-translate-y-0.5">{body}</Link> : <div key={n.id}>{body}</div>;
        })}
      </div>
    </section>
  );
}
