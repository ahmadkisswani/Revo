import { useDeferredValue, useState } from "react";
import { Link } from "react-router";
import { useListings, type MarketFilter } from "../api/market";
import { Icon } from "../components/Icon";
import { ListingCard } from "../components/ListingCard";
import { useI18n } from "../i18n";
import type { MessageKey } from "../i18n/en";

const CHIPS: { label: MessageKey; filter: MarketFilter }[] = [
  { label: "market.all", filter: {} },
  { label: "market.carsSale", filter: { category: "car", kind: "sale" } },
  { label: "market.carsRent", filter: { category: "car", kind: "rent" } },
  { label: "market.parts", filter: { category: "part" } },
];

export function Market() {
  const { t } = useI18n();
  const [chip, setChip] = useState(0);
  const [search, setSearch] = useState("");
  const q = useDeferredValue(search);
  const listings = useListings({ ...CHIPS[chip]!.filter, q });
  const items = listings.data?.pages.flatMap((page) => page.items) ?? [];

  return (
    <>
      <header className="topbar">
        <h1 className="topbar__title">{t("market.title")}</h1>
        <Link to="/market/new" className="button button--signal button--small">
          {t("market.sell")}
        </Link>
      </header>
      <section className="page__body page__body--wide">
        <div className="market-tools">
          <input
            className="field__input search"
            type="search"
            dir="auto"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder={t("market.searchHint")}
            aria-label={t("market.search")}
          />
          <div className="chips" role="tablist" aria-label={t("market.title")}>
            {CHIPS.map((item, index) => (
              <button
                key={item.label}
                type="button"
                role="tab"
                aria-selected={chip === index}
                className="chip"
                onClick={() => setChip(index)}
              >
                {t(item.label)}
              </button>
            ))}
          </div>
        </div>

        {listings.isPending && (
          <div className="listing-grid" aria-busy="true">
            {[0, 1, 2].map((i) => (
              <div key={i} className="skeleton listing-card listing-card--skeleton" />
            ))}
          </div>
        )}
        {listings.isError && (
          <p className="notice" role="alert">
            {t("error.generic")}
          </p>
        )}
        {listings.isSuccess && items.length === 0 && (
          <div className="empty">
            <Icon name="market" size={40} />
            <h2 className="empty__title">{t("market.empty")}</h2>
            <p className="empty__text">{t("market.emptyText")}</p>
            <Link to="/market/new" className="button button--primary">
              {t("market.sell")}
            </Link>
          </div>
        )}
        {items.length > 0 && (
          <div className="listing-grid">
            {items.map((listing) => (
              <ListingCard key={listing.id} listing={listing} />
            ))}
          </div>
        )}
        {listings.hasNextPage && (
          <button
            type="button"
            className="button button--block"
            onClick={() => listings.fetchNextPage()}
            disabled={listings.isFetchingNextPage}
          >
            {t("market.more")}
          </button>
        )}
      </section>
    </>
  );
}
