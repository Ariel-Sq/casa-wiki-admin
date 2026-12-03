import Link from 'next/link';
import { ArrowDownRight, DollarSign, Percent, ShoppingBag } from 'lucide-react';
import { getStats } from '@/lib/admin-api';
import { requireRole } from '@/lib/guards';

export const dynamic = 'force-dynamic';

const STATUS_LABEL: Record<string, string> = {
  pending_transfer: 'Pendiente de pago',
  paid_preparing: 'En fabricación',
  paid_ready_to_ship: 'Listo para enviar',
  paid_shipped: 'Enviado',
  paid_delivered: 'Entregado',
  cancelled: 'Cancelado',
  expired: 'Expirado',
  refunded: 'Devuelto',
  processing_payment: 'Pagando',
};

const money = (value: number) =>
  new Intl.NumberFormat('es-AR', {
    style: 'currency',
    currency: 'ARS',
    maximumFractionDigits: 0,
  }).format(value);

export default async function AdminStatsPage({
  searchParams,
}: {
  searchParams: Promise<{ days?: string }>;
}) {
  await requireRole(['owner', 'admin']);

  const { days } = await searchParams;
  const span = Number(days) || 30;
  const stats = await getStats(span);

  const maxRevenue = Math.max(1, ...stats.daily.map((d) => d.revenue));
  const cards = [
    {
      label: 'Facturación',
      value: money(stats.totals.revenue),
      icon: DollarSign,
    },
    {
      label: 'Pedidos pagados',
      value: String(stats.totals.orders),
      icon: ShoppingBag,
    },
    {
      label: 'Ticket promedio',
      value: money(stats.totals.average),
      icon: Percent,
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Estadísticas</h1>
          <p className="text-sm text-muted-foreground">
            Ventas de los últimos {stats.days} días.
          </p>
        </div>
        <div className="flex gap-2 text-sm">
          {[7, 30, 90, 365].map((option) => (
            <Link
              key={option}
              href={`/estadisticas?days=${option}`}
              className={`rounded-lg px-3 py-1.5 font-medium ${
                stats.days === option
                  ? 'bg-primary text-primary-foreground'
                  : 'bg-muted hover:bg-muted/70'
              }`}
            >
              {option === 365 ? '1 año' : `${option} días`}
            </Link>
          ))}
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        {cards.map((card) => {
          const Icon = card.icon;
          return (
            <div key={card.label} className="rounded-xl border bg-card p-5">
              <div className="flex items-center gap-2 text-sm text-muted-foreground">
                <Icon className="h-4 w-4" />
                {card.label}
              </div>
              <p className="mt-2 text-2xl font-bold">{card.value}</p>
            </div>
          );
        })}
      </div>

      <section className="rounded-xl border bg-card p-5">
        <h2 className="text-lg font-semibold">Facturación por día</h2>
        {stats.daily.length === 0 ? (
          <p className="mt-2 text-sm text-muted-foreground">
            Sin ventas cobradas en el período.
          </p>
        ) : (
          <div className="mt-4 flex h-40 items-end gap-1">
            {stats.daily.map((day) => (
              <div
                key={day.day}
                className="group relative flex-1 rounded-t bg-primary/70 hover:bg-primary"
                style={{
                  height: `${Math.max(4, (day.revenue / maxRevenue) * 100)}%`,
                }}
                title={`${day.day}: ${money(day.revenue)} (${day.orders} ped.)`}
              />
            ))}
          </div>
        )}
      </section>

      <div className="grid gap-4 lg:grid-cols-2">
        <section className="rounded-xl border bg-card p-5">
          <h2 className="text-lg font-semibold">Pedidos por estado</h2>
          <ul className="mt-3 space-y-2 text-sm">
            {stats.byStatus.length === 0 && (
              <li className="text-muted-foreground">Sin pedidos.</li>
            )}
            {stats.byStatus.map((row) => (
              <li key={row.status} className="flex justify-between gap-3">
                <span>{STATUS_LABEL[row.status] ?? row.status}</span>
                <span className="font-semibold">{row.count}</span>
              </li>
            ))}
          </ul>
        </section>

        <section className="rounded-xl border bg-card p-5">
          <h2 className="text-lg font-semibold">Más vendidos</h2>
          <ul className="mt-3 space-y-2 text-sm">
            {stats.topProducts.length === 0 && (
              <li className="text-muted-foreground">
                Sin ventas en el período.
              </li>
            )}
            {stats.topProducts.map((row) => (
              <li key={row.title} className="flex justify-between gap-3">
                <span className="line-clamp-1">{row.title}</span>
                <span className="whitespace-nowrap text-muted-foreground">
                  {row.units} u · {money(row.revenue)}
                </span>
              </li>
            ))}
          </ul>
        </section>
      </div>

      <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <ArrowDownRight className="h-3.5 w-3.5" />
        Se cuentan como venta los pedidos pagados (en fabricación, listos,
        enviados y entregados).
      </p>
    </div>
  );
}
