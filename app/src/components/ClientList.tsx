import { cn, formatPercent } from "@/lib/utils";
import { agencyCity, productLabel, RISK_TEXT } from "@/lib/labels";
import { bandFromProbability, fullName, num, str, type Row } from "@/lib/customer";
import { Button } from "@/components/ui/button";

type Props = {
  clients: Row[] | null;
  error: string | null;
  selectedId: string | null;
  onSelect: (id: string) => void;
  onRetry: () => void;
};

export function ClientList({ clients, error, selectedId, onSelect, onRetry }: Props) {
  return (
    <nav
      aria-label="Clients à contacter"
      className="border-line lg:w-[320px] lg:shrink-0 lg:border-r lg:px-4 lg:py-6"
    >
      <h2 className="px-6 pt-4 text-sm text-muted lg:px-3 lg:pt-0">À appeler aujourd'hui</h2>

      {error ? (
        <div className="m-6 rounded-item border border-line bg-surface p-4 lg:m-3">
          <p className="text-[15px]">{error}</p>
          <Button variant="outline" className="mt-3" onClick={onRetry}>
            Réessayer
          </Button>
        </div>
      ) : !clients ? (
        <ul aria-busy="true" className="flex gap-2 overflow-hidden px-6 py-3 lg:flex-col lg:px-0">
          {Array.from({ length: 6 }, (_, i) => (
            <li key={i} className="h-[62px] min-w-[220px] animate-pulse rounded-item bg-line/50 lg:min-w-0" />
          ))}
        </ul>
      ) : clients.length === 0 ? (
        <p className="px-6 py-3 text-[15px] text-muted lg:px-3">Aucun client prioritaire pour le moment.</p>
      ) : (
        <ul className="flex snap-x gap-1 overflow-x-auto px-6 py-3 lg:flex-col lg:overflow-visible lg:px-0">
          {clients.map((client) => {
            const id = str(client, "customer_id");
            const p = num(client, "churn_probability");
            const selected = id === selectedId;
            return (
              <li key={id} className="snap-start">
                <button
                  type="button"
                  aria-current={selected ? "true" : undefined}
                  onClick={() => onSelect(id)}
                  className={cn(
                    "flex w-full min-w-[220px] items-start justify-between gap-3 rounded-item border px-3 py-3 text-left transition-colors lg:min-w-0",
                    selected ? "border-line bg-surface" : "border-transparent hover:bg-surface/60",
                  )}
                >
                  <span className="min-w-0">
                    <span className="block truncate font-semibold">{fullName(client)}</span>
                    <span className="block truncate text-sm text-muted">
                      {productLabel(str(client, "main_product_family"))} · {agencyCity(str(client, "agency_name"))}
                    </span>
                  </span>
                  <span className={cn("tnum shrink-0 text-sm font-semibold", RISK_TEXT[bandFromProbability(p)])}>
                    {formatPercent(p)}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </nav>
  );
}
