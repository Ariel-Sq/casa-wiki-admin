/**
 * Human labels for the user roles. The API keeps the English enum values
 * (`owner`, `admin`, …); the panel only shows these.
 */
export const ROLE_LABELS: Record<string, string> = {
  owner: 'dueño',
  admin: 'administrador',
  editor: 'editor',
  sales: 'ventas',
  customer: 'cliente',
};

export function roleLabel(role: string): string {
  return ROLE_LABELS[role] ?? role;
}
