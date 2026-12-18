import { MAX_CARS_PER_GARAGE } from "@revo/contracts";
import { Link } from "react-router";
import { useMyCars } from "../api/garage";
import { CarCard } from "../components/CarCard";
import { Icon } from "../components/Icon";
import { useI18n } from "../i18n";

export function Garage() {
  const { t } = useI18n();
  const cars = useMyCars();

  return (
    <>
      <header className="topbar">
        <Link to="/me" className="topbar__back">
          {t("app.back")}
        </Link>
        <h1 className="topbar__title">{t("garage.title")}</h1>
        <span aria-hidden="true" />
      </header>

      {cars.isPending && (
        <div className="page__body" aria-busy="true">
          <div className="skeleton car-card" />
        </div>
      )}

      {cars.isError && (
        <div className="page__body">
          <p className="notice" role="alert">
            {t("error.generic")}
          </p>
          <button className="button" type="button" onClick={() => cars.refetch()}>
            {t("app.retry")}
          </button>
        </div>
      )}

      {cars.data?.length === 0 && (
        <section className="empty" aria-labelledby="home-empty">
          <Icon name="car" size={40} />
          <h2 id="home-empty" className="empty__title">
            {t("home.title")}
          </h2>
          <p className="empty__text">{t("garage.emptyText")}</p>
          <Link to="/garage/new" className="button button--primary">
            {t("garage.add")}
          </Link>
        </section>
      )}

      {cars.data && cars.data.length > 0 && (
        <section className="page__body" aria-labelledby="garage-heading">
          <div className="section-head">
            <span id="garage-heading" className="visually-hidden">
              {t("garage.title")}
            </span>
            {cars.data.length < MAX_CARS_PER_GARAGE && (
              <Link to="/garage/new" className="button">
                {t("garage.addShort")}
              </Link>
            )}
          </div>
          <div className="car-list">
            {cars.data.map((car) => (
              <CarCard key={car.id} car={car} />
            ))}
          </div>
        </section>
      )}
    </>
  );
}
