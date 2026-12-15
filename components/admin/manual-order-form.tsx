'use client';

import { useMemo, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { Plus, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Checkbox } from '@/components/ui/checkbox';
import {
  createManualOrder,
  type AdminProduct,
  type ManualOrderItemInput,
} from '@/lib/admin-api';

type RowKind = 'catalog' | 'custom';

interface Row {
  key: string;
  kind: RowKind;
  variationId: string;
  title: string;
  quantity: string;
  unitPrice: string;
}

const money = (value: number) =>
  '$ ' + Math.round(value).toLocaleString('es-AR');

/** Loose check: catches typos like a missing @ or domain before the API does. */
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

let rowSeq = 0;
const newRow = (kind: RowKind): Row => ({
  key: `row-${(rowSeq += 1)}`,
  kind,
  variationId: '',
  title: '',
  quantity: '1',
  unitPrice: '',
});

export function ManualOrderForm({ products }: { products: AdminProduct[] }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  const catalogue = useMemo(() => {
    const rows = products.flatMap((product) =>
      product.variations.map((variation) => ({
        id: variation.id,
        name: variation.name,
        price: Number(variation.price),
        sku: variation.sku,
      })),
    );
    return rows.sort((a, b) => a.name.localeCompare(b.name, 'es'));
  }, [products]);

  const priceById = useMemo(
    () => new Map(catalogue.map((variation) => [variation.id, variation.price])),
    [catalogue],
  );

  const [rows, setRows] = useState<Row[]>([newRow('catalog')]);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [dni, setDni] = useState('');
  const [deliveryMethod, setDeliveryMethod] = useState<'pickup' | 'delivery'>(
    'pickup',
  );
  const [address, setAddress] = useState('');
  const [addressNumber, setAddressNumber] = useState('');
  const [floor, setFloor] = useState('');
  const [apartment, setApartment] = useState('');
  const [city, setCity] = useState('');
  const [state, setState] = useState('');
  const [postalCode, setPostalCode] = useState('');
  const [deliveryNotes, setDeliveryNotes] = useState('');
  const [deposit, setDeposit] = useState('');
  const [depositPaid, setDepositPaid] = useState(false);
  const [sendEmail, setSendEmail] = useState(true);
  const [internalNotes, setInternalNotes] = useState('');

  const updateRow = (key: string, patch: Partial<Row>) => {
    setRows((prev) =>
      prev.map((row) => (row.key === key ? { ...row, ...patch } : row)),
    );
  };

  /** Unit price of one row: negotiated override, else catalogue price. */
  const rowPrice = (row: Row): number => {
    if (row.unitPrice.trim() !== '') return Number(row.unitPrice) || 0;
    if (row.kind === 'catalog') return priceById.get(row.variationId) ?? 0;
    return 0;
  };

  const rowQuantity = (row: Row) => Math.max(1, Math.trunc(Number(row.quantity) || 0));

  const total = rows.reduce(
    (sum, row) => sum + rowPrice(row) * rowQuantity(row),
    0,
  );
  const suggestedDeposit = Math.round(total * 50) / 100;
  const depositValue =
    deposit.trim() === '' ? suggestedDeposit : Number(deposit) || 0;
  const balance = Math.max(0, total - depositValue);

  const save = () => {
    const customerName = name.trim();
    if (!customerName) {
      toast.error('Poné el nombre del cliente');
      return;
    }

    if (email.trim() && !EMAIL_RE.test(email.trim())) {
      toast.error('Revisá el email del cliente (ejemplo@dominio.com)');
      return;
    }

    const items: ManualOrderItemInput[] = [];
    for (const row of rows) {
      const quantity = rowQuantity(row);
      if (row.kind === 'catalog') {
        if (!row.variationId) {
          toast.error('Elegí el producto en cada línea del catálogo');
          return;
        }
        items.push({
          variationId: row.variationId,
          quantity,
          ...(row.unitPrice.trim() !== ''
            ? { unitPrice: Number(row.unitPrice) }
            : {}),
        });
      } else {
        if (!row.title.trim()) {
          toast.error('Las líneas libres necesitan una descripción');
          return;
        }
        if (row.unitPrice.trim() === '' || Number(row.unitPrice) < 0) {
          toast.error('Las líneas libres necesitan un precio');
          return;
        }
        items.push({
          title: row.title.trim(),
          quantity,
          unitPrice: Number(row.unitPrice),
        });
      }
    }

    if (items.length === 0) {
      toast.error('Agregá al menos un ítem');
      return;
    }

    if (
      deliveryMethod === 'delivery' &&
      (!address.trim() ||
        !addressNumber.trim() ||
        !city.trim() ||
        !state.trim() ||
        !postalCode.trim())
    ) {
      toast.error('Completá calle, número, localidad, provincia y código postal');
      return;
    }

    startTransition(async () => {
      try {
        const result = await createManualOrder({
          customerName,
          customerEmail: email.trim() || undefined,
          customerPhone: phone.trim() || undefined,
          customerDni: dni.trim() || undefined,
          items,
          deliveryMethod,
          ...(deliveryMethod === 'delivery'
            ? {
                deliveryAddress: address.trim(),
                deliveryNumber: addressNumber.trim(),
                deliveryFloor: floor.trim() || undefined,
                deliveryApartment: apartment.trim() || undefined,
                deliveryCity: city.trim(),
                deliveryState: state.trim(),
                deliveryPostalCode: postalCode.trim(),
                deliveryNotes: deliveryNotes.trim() || undefined,
              }
            : {}),
          ...(deposit.trim() !== ''
            ? { depositAmount: Number(deposit) }
            : {}),
          depositPaid,
          sendEmail,
          internalNotes: internalNotes.trim() || undefined,
        });
        if (!result.ok) {
          toast.error(result.error);
          return;
        }
        const ref = result.order.id.slice(0, 8).toUpperCase();
        toast.success(`Pedido CW-${ref} creado`);
        router.push('/orders');
        router.refresh();
      } catch (error) {
        toast.error(error instanceof Error ? error.message : 'No se pudo crear');
      }
    });
  };

  return (
    <div className="space-y-4">
      <section className="rounded-xl border bg-card p-4">
        <h2 className="font-semibold">Cliente</h2>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <Label htmlFor="customer-name">Nombre y apellido *</Label>
            <Input
              id="customer-name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="Ana Gómez"
              className="mt-1"
            />
          </div>
          <div>
            <Label htmlFor="customer-email">Email</Label>
            <Input
              id="customer-email"
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="ana@ejemplo.com"
              className="mt-1"
            />
          </div>
          <div>
            <Label htmlFor="customer-phone">WhatsApp</Label>
            <Input
              id="customer-phone"
              value={phone}
              onChange={(event) => setPhone(event.target.value)}
              placeholder="11 5555-0000"
              className="mt-1"
            />
          </div>
          <div>
            <Label htmlFor="customer-dni">DNI / CUIT</Label>
            <Input
              id="customer-dni"
              value={dni}
              onChange={(event) => setDni(event.target.value)}
              className="mt-1"
            />
          </div>
        </div>
      </section>

      <section className="rounded-xl border bg-card p-4">
        <div className="flex items-center justify-between gap-3">
          <h2 className="font-semibold">Ítems</h2>
          <div className="flex gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setRows((prev) => [...prev, newRow('catalog')])}
            >
              <Plus className="h-3.5 w-3.5" /> Del catálogo
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setRows((prev) => [...prev, newRow('custom')])}
            >
              <Plus className="h-3.5 w-3.5" /> Ítem libre
            </Button>
          </div>
        </div>

        <div className="mt-3 space-y-3">
          {rows.map((row) => (
            <div
              key={row.key}
              className="grid gap-2 rounded-lg border border-dashed p-3 sm:grid-cols-12"
            >
              <div className="sm:col-span-6">
                {row.kind === 'catalog' ? (
                  <select
                    value={row.variationId}
                    onChange={(event) =>
                      updateRow(row.key, { variationId: event.target.value })
                    }
                    className="border-input h-9 w-full rounded-md border bg-transparent px-3 text-sm"
                  >
                    <option value="">Elegí un producto…</option>
                    {catalogue.map((variation) => (
                      <option key={variation.id} value={variation.id}>
                        {variation.name} — {money(variation.price)}
                      </option>
                    ))}
                  </select>
                ) : (
                  <Input
                    value={row.title}
                    onChange={(event) =>
                      updateRow(row.key, { title: event.target.value })
                    }
                    placeholder="Descripción de la pieza a medida"
                  />
                )}
              </div>
              <div className="sm:col-span-2">
                <Input
                  type="number"
                  min={1}
                  value={row.quantity}
                  onChange={(event) =>
                    updateRow(row.key, { quantity: event.target.value })
                  }
                  aria-label="Cantidad"
                />
              </div>
              <div className="sm:col-span-3">
                <Input
                  type="number"
                  min={0}
                  step="0.01"
                  value={row.unitPrice}
                  onChange={(event) =>
                    updateRow(row.key, { unitPrice: event.target.value })
                  }
                  placeholder={
                    row.kind === 'catalog' && row.variationId
                      ? money(priceById.get(row.variationId) ?? 0)
                      : 'Precio unitario'
                  }
                  aria-label="Precio unitario"
                />
              </div>
              <div className="flex items-center justify-end sm:col-span-1">
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() =>
                    setRows((prev) =>
                      prev.length === 1
                        ? [newRow('catalog')]
                        : prev.filter((item) => item.key !== row.key),
                    )
                  }
                  aria-label="Quitar ítem"
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
              <p className="text-xs text-muted-foreground sm:col-span-12">
                {money(rowPrice(row))} × {rowQuantity(row)} ={' '}
                <strong>{money(rowPrice(row) * rowQuantity(row))}</strong>
                {row.kind === 'catalog' && row.unitPrice.trim() !== '' ? (
                  <> · precio negociado</>
                ) : null}
              </p>
            </div>
          ))}
        </div>
      </section>

      <section className="rounded-xl border bg-card p-4">
        <h2 className="font-semibold">Entrega</h2>
        <div className="mt-3 flex gap-2">
          <Button
            type="button"
            variant={deliveryMethod === 'pickup' ? 'default' : 'outline'}
            onClick={() => setDeliveryMethod('pickup')}
          >
            Retiro
          </Button>
          <Button
            type="button"
            variant={deliveryMethod === 'delivery' ? 'default' : 'outline'}
            onClick={() => setDeliveryMethod('delivery')}
          >
            Envío a domicilio
          </Button>
        </div>

        {deliveryMethod === 'delivery' ? (
          <div className="mt-3 grid gap-3 sm:grid-cols-6">
            <div className="sm:col-span-4">
              <Label htmlFor="address">Calle *</Label>
              <Input
                id="address"
                value={address}
                onChange={(event) => setAddress(event.target.value)}
                className="mt-1"
              />
            </div>
            <div className="sm:col-span-2">
              <Label htmlFor="address-number">Número *</Label>
              <Input
                id="address-number"
                value={addressNumber}
                onChange={(event) => setAddressNumber(event.target.value)}
                className="mt-1"
              />
            </div>
            <div className="sm:col-span-2">
              <Label htmlFor="floor">Piso</Label>
              <Input
                id="floor"
                value={floor}
                onChange={(event) => setFloor(event.target.value)}
                className="mt-1"
              />
            </div>
            <div className="sm:col-span-2">
              <Label htmlFor="apartment">Depto</Label>
              <Input
                id="apartment"
                value={apartment}
                onChange={(event) => setApartment(event.target.value)}
                className="mt-1"
              />
            </div>
            <div className="sm:col-span-2">
              <Label htmlFor="postal-code">CP *</Label>
              <Input
                id="postal-code"
                value={postalCode}
                onChange={(event) => setPostalCode(event.target.value)}
                className="mt-1"
              />
            </div>
            <div className="sm:col-span-3">
              <Label htmlFor="city">Localidad *</Label>
              <Input
                id="city"
                value={city}
                onChange={(event) => setCity(event.target.value)}
                className="mt-1"
              />
            </div>
            <div className="sm:col-span-3">
              <Label htmlFor="state">Provincia *</Label>
              <Input
                id="state"
                value={state}
                onChange={(event) => setState(event.target.value)}
                className="mt-1"
                placeholder="Buenos Aires"
              />
            </div>
            <div className="sm:col-span-6">
              <Label htmlFor="delivery-notes">Aclaraciones de entrega</Label>
              <Textarea
                id="delivery-notes"
                rows={2}
                value={deliveryNotes}
                onChange={(event) => setDeliveryNotes(event.target.value)}
                className="mt-1"
              />
            </div>
          </div>
        ) : (
          <p className="mt-3 rounded-lg bg-muted/40 p-2 text-sm text-muted-foreground">
            Retira en el depósito de Buenos Aires. Se coordina por WhatsApp.
          </p>
        )}
      </section>

      <section className="rounded-xl border bg-card p-4">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2 className="font-semibold">Cobro</h2>
            <p className="text-sm text-muted-foreground">
              Total {money(total)} · seña sugerida {money(suggestedDeposit)} (50%)
            </p>
          </div>
          <div className="w-full max-w-[220px]">
            <Label htmlFor="deposit">Seña</Label>
            <div className="mt-1 flex gap-2">
              <Input
                id="deposit"
                type="number"
                min={0}
                step="0.01"
                value={deposit}
                onChange={(event) => setDeposit(event.target.value)}
                placeholder={String(suggestedDeposit)}
              />
              <Button
                type="button"
                variant="outline"
                onClick={() => setDeposit(String(suggestedDeposit))}
              >
                50%
              </Button>
            </div>
          </div>
        </div>

        <div className="mt-3 flex flex-wrap gap-6">
          <label className="flex items-center gap-2 text-sm">
            <Checkbox
              checked={depositPaid}
              onCheckedChange={(value) => setDepositPaid(value === true)}
            />
            Seña ya acreditada (pasa a “En fabricación”)
          </label>
          <label className="flex items-center gap-2 text-sm">
            <Checkbox
              checked={sendEmail}
              onCheckedChange={(value) => setSendEmail(value === true)}
            />
            Enviar email de confirmación al cliente
          </label>
        </div>

        <p className="mt-3 text-sm text-muted-foreground">
          Saldo {deliveryMethod === 'pickup' ? 'al retirar' : 'al entregar'}:{' '}
          <strong>{money(balance)}</strong>
        </p>

        <div className="mt-3">
          <Label htmlFor="internal-notes">Nota interna (no sale en el comprobante)</Label>
          <Textarea
            id="internal-notes"
            rows={2}
            value={internalNotes}
            onChange={(event) => setInternalNotes(event.target.value)}
            className="mt-1"
          />
        </div>
      </section>

      <div className="flex justify-end gap-2">
        <Button
          type="button"
          variant="outline"
          onClick={() => router.push('/orders')}
          disabled={pending}
        >
          Cancelar
        </Button>
        <Button type="button" onClick={save} disabled={pending}>
          {pending ? 'Creando…' : 'Crear pedido'}
        </Button>
      </div>
    </div>
  );
}
