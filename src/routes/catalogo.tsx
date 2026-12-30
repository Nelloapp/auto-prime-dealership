import { useMemo } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Search, SlidersHorizontal, X } from "lucide-react";
import { CarCard } from "@/components/CarCard";
import { SignedImagesProvider } from "@/components/StoredImage";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { socialMeta } from "@/lib/seo";
import { carsQuery, primaryImage } from "@/lib/cars";
import { responsiveSignedUrlsQuery, signedUrlsQuery } from "@/lib/storage";
import { FUEL_LABELS, GEARBOX_LABELS, formatPrice } from "@/lib/site";

const ANY = "tutte";

type CatalogSearch = {
  q: string;
  brand: string;
  fuel: string;
  gearbox: string;
  maxPrice: string;
  maxKm: string;
  sort: string;
  pronta: boolean;
  filtri: boolean;
};

const DEFAULTS: CatalogSearch = {
  q: "",
  brand: ANY,
  fuel: ANY,
  gearbox: ANY,
  maxPrice: "",
  maxKm: "",
  sort: "recenti",
  pronta: false,
  filtri: false,
};

const str = (v: unknown, fallback: string) =>
  typeof v === "string" ? v.slice(0, 60) : fallback;

export const Route = createFileRoute("/catalogo")({
  staticData: { sitemap: true },
  // Solo i parametri presenti nell'URL vengono valorizzati: così /catalogo "pulito"
  // non viene reindirizzato verso un indirizzo con filtri predefiniti (male per Google).
  validateSearch: (search: Record<string, unknown>): Partial<CatalogSearch> => {
    const out: Partial<CatalogSearch> = {};
    if (search["q"] !== undefined) out.q = str(search["q"], DEFAULTS.q);
    if (search["brand"] !== undefined) out.brand = str(search["brand"], DEFAULTS.brand);
    if (search["fuel"] !== undefined) out.fuel = str(search["fuel"], DEFAULTS.fuel);
    if (search["gearbox"] !== undefined) out.gearbox = str(search["gearbox"], DEFAULTS.gearbox);
    if (search["maxPrice"] !== undefined)
      out.maxPrice = str(search["maxPrice"], DEFAULTS.maxPrice).replace(/\D/g, "");
    if (search["maxKm"] !== undefined)
      out.maxKm = str(search["maxKm"], DEFAULTS.maxKm).replace(/\D/g, "");
    if (search["sort"] !== undefined) out.sort = str(search["sort"], DEFAULTS.sort);
    if (search["pronta"] !== undefined)
      out.pronta = search["pronta"] === true || search["pronta"] === "true";
    if (search["filtri"] !== undefined)
      out.filtri = search["filtri"] === true || search["filtri"] === "true";
    return out;
  },
  head: ({ match }) => {
    const search = match.search as Record<string, unknown>;
    // Solo il catalogo "pulito" viene indicizzato: le combinazioni di filtri no.
    const hasFilters =
      (["q", "brand", "fuel", "gearbox", "maxPrice", "maxKm", "sort"] as const).some(
        (k) => typeof search[k] === "string" && search[k] !== DEFAULTS[k],
      ) || search["pronta"] === true;
    const base = socialMeta({
      title: "Parco auto usate — Auto Prime Pompei",
      description:
        "Sfoglia tutte le auto usate disponibili da Auto Prime a Pompei: filtra per marca, alimentazione, cambio, prezzo e chilometraggio.",
      path: "/catalogo",
    });
    return hasFilters
      ? { ...base, meta: [...base.meta, { name: "robots", content: "noindex, follow" }] }
      : base;
  },
  loader: async ({ context }) => {
    const cars = await context.queryClient.ensureQueryData(carsQuery);
    const paths = cars.map(primaryImage).filter((path): path is string => Boolean(path));
    if (paths.length > 0) {
      await Promise.all([
        context.queryClient.ensureQueryData(signedUrlsQuery(paths)),
        context.queryClient.ensureQueryData(
          responsiveSignedUrlsQuery(paths, { widths: [360, 560, 800], aspectRatio: 0.75, quality: 76, resize: "cover" }),
        ),
      ]);
    }
    return cars;
  },
  component: Catalogo,
  errorComponent: ({ error }) => (
    <main className="mx-auto max-w-2xl px-4 py-24 text-center" role="alert">
      <h1 className="font-display text-2xl font-black">Errore nel caricamento</h1>
      <p className="mt-2 text-muted-foreground">
        {error instanceof Error ? error.message : "Riprova tra poco."}
      </p>
    </main>
  ),
});

function Chip({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`shrink-0 rounded-lg border px-3 py-2 font-display text-xs font-bold uppercase tracking-wide transition-colors ${
        active
          ? "border-primary bg-primary text-primary-foreground"
          : "border-border bg-background text-foreground hover:border-primary"
      }`}
    >
      {children}
    </button>
  );
}

function Catalogo() {
  const { data: cars, isLoading } = useQuery(carsQuery);
  const search: CatalogSearch = { ...DEFAULTS, ...Route.useSearch() };
  const navigate = useNavigate({ from: "/catalogo" });

  const set = (patch: Partial<CatalogSearch>) =>
    navigate({ search: (prev: Partial<CatalogSearch>) => ({ ...DEFAULTS, ...prev, ...patch }), replace: true });

  const { q, brand, fuel, gearbox, maxPrice, maxKm, sort, pronta, filtri } = search;

  const brands = useMemo(
    () => Array.from(new Set((cars ?? []).map((c) => c.brand))).sort(),
    [cars],
  );

  const activeCount = [
    q !== "",
    brand !== ANY,
    fuel !== ANY,
    gearbox !== ANY,
    maxPrice !== "",
    maxKm !== "",
    pronta,
  ].filter(Boolean).length;

  const results = useMemo(() => {
    let list = (cars ?? []).filter((c) => {
      const text = `${c.brand} ${c.model} ${c.version ?? ""}`.toLowerCase();
      if (q && !text.includes(q.toLowerCase())) return false;
      if (brand !== ANY && c.brand !== brand) return false;
      if (fuel !== ANY && c.fuel !== fuel) return false;
      if (gearbox !== ANY && c.gearbox !== gearbox) return false;
      if (maxPrice && Number(c.price) > Number(maxPrice)) return false;
      if (maxKm && c.km > Number(maxKm)) return false;
      if (pronta && !(c.ready_delivery && c.status === "disponibile")) return false;
      return true;
    });
    list = [...list].sort((a, b) => {
      if (sort === "prezzo-asc") return Number(a.price) - Number(b.price);
      if (sort === "prezzo-desc") return Number(b.price) - Number(a.price);
      if (sort === "km-asc") return a.km - b.km;
      if (sort === "anno-desc") return b.year - a.year;
      return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
    });
    return list.sort((a, b) => Number(a.status === "venduta") - Number(b.status === "venduta"));
  }, [cars, q, brand, fuel, gearbox, maxPrice, maxKm, sort, pronta]);

  return (
    <main className="mx-auto max-w-6xl px-4 py-10">
      <h1 className="font-display text-3xl font-black uppercase sm:text-4xl">Parco auto</h1>
      <p className="mt-1 font-mono text-xs text-muted-foreground">
        {isLoading ? "Caricamento..." : `${results.length} auto trovate`}
      </p>

      <div className="mt-6 space-y-3 rounded-2xl bg-card p-4 shadow-card">
        <div className="flex gap-2">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={q}
              onChange={(e) => set({ q: e.target.value })}
              placeholder="Cerca marca o modello"
              className="h-12 pl-9"
            />
          </div>
          <Button
            variant={filtri ? "cta" : "outline"}
            size="lg"
            className="shrink-0"
            onClick={() => set({ filtri: !filtri })}
          >
            <SlidersHorizontal /> Filtri
            {activeCount > 0 && (
              <span className="ml-1 rounded-full bg-primary-deep px-1.5 font-mono text-[11px] text-primary-foreground">
                {activeCount}
              </span>
            )}
          </Button>
        </div>

        <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
          <Chip active={pronta} onClick={() => set({ pronta: !pronta })}>
            Pronta consegna
          </Chip>
          <Chip
            active={maxPrice === "10000"}
            onClick={() => set({ maxPrice: maxPrice === "10000" ? "" : "10000" })}
          >
            Fino a {formatPrice(10000)}
          </Chip>
          <Chip
            active={maxPrice === "15000"}
            onClick={() => set({ maxPrice: maxPrice === "15000" ? "" : "15000" })}
          >
            Fino a {formatPrice(15000)}
          </Chip>
          <Chip
            active={maxKm === "100000"}
            onClick={() => set({ maxKm: maxKm === "100000" ? "" : "100000" })}
          >
            Meno di 100.000 km
          </Chip>
          <Chip
            active={gearbox === "automatico"}
            onClick={() => set({ gearbox: gearbox === "automatico" ? ANY : "automatico" })}
          >
            Automatico
          </Chip>
          <Chip
            active={fuel === "diesel"}
            onClick={() => set({ fuel: fuel === "diesel" ? ANY : "diesel" })}
          >
            Diesel
          </Chip>
          {activeCount > 0 && (
            <button
              type="button"
              onClick={() => set({ ...DEFAULTS, filtri, sort })}
              className="inline-flex shrink-0 items-center gap-1 rounded-lg px-3 py-2 font-display text-xs font-bold uppercase tracking-wide text-muted-foreground hover:text-primary"
            >
              <X className="size-3.5" /> Azzera
            </button>
          )}
        </div>

        {filtri && (
          <div className="grid gap-3 pt-2 sm:grid-cols-2 lg:grid-cols-3">
            <div>
              <Label className="mb-1 block text-xs">Marca</Label>
              <Select value={brand} onValueChange={(v) => set({ brand: v })}>
                <SelectTrigger className="h-11">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ANY}>Tutte le marche</SelectItem>
                  {brands.map((b) => (
                    <SelectItem key={b} value={b}>
                      {b}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label className="mb-1 block text-xs">Alimentazione</Label>
              <Select value={fuel} onValueChange={(v) => set({ fuel: v })}>
                <SelectTrigger className="h-11">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ANY}>Tutte</SelectItem>
                  {Object.entries(FUEL_LABELS).map(([k, v]) => (
                    <SelectItem key={k} value={k}>
                      {v}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label className="mb-1 block text-xs">Cambio</Label>
              <Select value={gearbox} onValueChange={(v) => set({ gearbox: v })}>
                <SelectTrigger className="h-11">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ANY}>Tutti</SelectItem>
                  {Object.entries(GEARBOX_LABELS).map(([k, v]) => (
                    <SelectItem key={k} value={k}>
                      {v}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label className="mb-1 block text-xs">Prezzo massimo (€)</Label>
              <Input
                inputMode="numeric"
                value={maxPrice}
                onChange={(e) => set({ maxPrice: e.target.value.replace(/\D/g, "") })}
                className="h-11"
                placeholder="es. 15000"
              />
            </div>
            <div>
              <Label className="mb-1 block text-xs">Km massimi</Label>
              <Input
                inputMode="numeric"
                value={maxKm}
                onChange={(e) => set({ maxKm: e.target.value.replace(/\D/g, "") })}
                className="h-11"
                placeholder="es. 120000"
              />
            </div>
            <div>
              <Label className="mb-1 block text-xs">Ordina per</Label>
              <Select value={sort} onValueChange={(v) => set({ sort: v })}>
                <SelectTrigger className="h-11">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="recenti">Più recenti</SelectItem>
                  <SelectItem value="prezzo-asc">Prezzo crescente</SelectItem>
                  <SelectItem value="prezzo-desc">Prezzo decrescente</SelectItem>
                  <SelectItem value="km-asc">Km crescenti</SelectItem>
                  <SelectItem value="anno-desc">Anno più recente</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
        )}
      </div>

      {results.length === 0 && !isLoading ? (
        <div className="mt-10 rounded-2xl bg-card p-10 text-center shadow-card">
          <p className="text-muted-foreground">Nessuna auto corrisponde ai filtri selezionati.</p>
          <Button
            variant="cta"
            size="lg"
            className="mt-5"
            onClick={() => set({ ...DEFAULTS, filtri, sort })}
          >
            Azzera i filtri
          </Button>
        </div>
      ) : (
        <div className="mt-6 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          <SignedImagesProvider
            paths={results.map(primaryImage).filter((path): path is string => Boolean(path))}
            responsive={{ widths: [360, 560, 800], aspectRatio: 0.75, quality: 76, resize: "cover" }}
          >
            {results.map((car, index) => (
              <CarCard key={car.id} car={car} priority={index < 3} />
            ))}
          </SignedImagesProvider>
        </div>
      )}
    </main>
  );
}
