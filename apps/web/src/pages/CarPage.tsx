import { useState, type ChangeEvent } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import { useQueryClient } from "@tanstack/react-query";
import { MY_CARS_KEY, uploadCarPhoto, useCar, useRemoveCar } from "../api/garage";
import { useSession } from "../api/session";
import { CarTitle } from "../components/CarCard";
import { Icon } from "../components/Icon";
import { useI18n } from "../i18n";
import { prepareForUpload } from "../lib/image";
import { SIZES, photoSources } from "../lib/photos";

export function CarPage() {
  const { t } = useI18n();
  const { id = "" } = useParams();
  const [search] = useSearchParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { data: user } = useSession();
  const car = useCar(id);
  const remove = useRemoveCar();
  const [uploading, setUploading] = useState(false);
  const [photoFailed, setPhotoFailed] = useState(search.get("photo") === "failed");
  const [confirming, setConfirming] = useState(false);

  const isMine = car.data && user && car.data.ownerId === user.id;

  async function onPhoto(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    setUploading(true);
    setPhotoFailed(false);
    try {
      const updated = await uploadCarPhoto(id, await prepareForUpload(file));
      queryClient.setQueryData(["garage", "car", id], updated);
      queryClient.invalidateQueries({ queryKey: MY_CARS_KEY });
    } catch {
      setPhotoFailed(true);
    } finally {
      setUploading(false);
    }
  }

  return (
    <>
      <header className="topbar">
        <Link to="/garage" className="topbar__back">
          {t("app.back")}
        </Link>
        <span aria-hidden="true" />
      </header>
      {car.isPending && <div className="skeleton car-hero" aria-busy="true" />}
      {car.isError && (
        <div className="page__body">
          <p className="notice">{t("garage.notFound")}</p>
        </div>
      )}
      {car.data && (
        <>
          <div className="car-hero">
            {car.data.photoUrl ? (
              <img {...photoSources(car.data.photoUrl, SIZES.gallery)} alt="" fetchPriority="high" />
            ) : (
              <Icon name="car" size={64} />
            )}
          </div>
          <div className="stripe" aria-hidden="true" />
          <section className="page__body">
            <div>
              {car.data.nickname && (
                <p className="car-card__nickname" dir="auto">
                  {car.data.nickname}
                </p>
              )}
              <h1 className="car-page__title" dir="auto">
                <CarTitle car={car.data} />
              </h1>
            </div>

            {photoFailed && (
              <p className="notice" role="alert">
                {t("garage.photoFailed")}
              </p>
            )}

            {isMine && (
              <div className="stack">
                <Link to={`/market/new?car=${id}`} className="button button--signal button--block">
                  {t("garage.sell")}
                </Link>
                <label className="button button--block">
                  {uploading
                    ? t("me.saving")
                    : car.data.photoUrl
                      ? t("garage.changePhoto")
                      : t("garage.addPhoto")}
                  <input
                    type="file"
                    accept="image/*"
                    className="visually-hidden"
                    onChange={onPhoto}
                    disabled={uploading}
                  />
                </label>
                {!confirming ? (
                  <button className="button button--quiet" type="button" onClick={() => setConfirming(true)}>
                    {t("garage.remove")}
                  </button>
                ) : (
                  <div className="panel">
                    <p>{t("garage.removeConfirm")}</p>
                    <div className="row">
                      <button
                        className="button button--danger"
                        type="button"
                        disabled={remove.isPending}
                        onClick={() =>
                          remove.mutate(id, { onSuccess: () => navigate("/garage", { replace: true }) })
                        }
                      >
                        {t("garage.removeYes")}
                      </button>
                      <button className="button" type="button" onClick={() => setConfirming(false)}>
                        {t("app.cancel")}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </section>
        </>
      )}
    </>
  );
}
