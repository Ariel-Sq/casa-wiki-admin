import Link from 'next/link';
import { listAllAdminProducts } from '@/lib/admin-api';
import { requireRole } from '@/lib/guards';
import { ManualOrderForm } from '@/components/admin/manual-order-form';

export const dynamic = 'force-dynamic';

export default async function NewOrderPage() {
  await requireRole(['owner', 'admin']);

  const products = await listAllAdminProducts();

  return (
    <div className="space-y-6">
      <div>
        <Link href="/orders" className="text-sm text-primary hover:underline">
          ← Volver a pedidos
        </Link>
        <h1 className="mt-2 text-2xl font-bold">Nuevo pedido</h1>
        <p className="text-sm text-muted-foreground">
          Para ventas por WhatsApp o teléfono. Se guarda como un pedido normal:
          recibe su Ref. CW-XXXXXXXX, comprobante y seguimiento de seña.
        </p>
      </div>

      <ManualOrderForm products={products} />
    </div>
  );
}
