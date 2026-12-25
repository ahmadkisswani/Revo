import { carLabel, type Car } from "@revo/contracts";
import { Fragment } from "react";
import { Link } from "react-router";
import { Icon } from "./Icon";
import { SIZES, photoSources } from "../lib/photos";

/**
 * The car's name as plain text, e.g. for a `<select>` option: the shared `carLabel`, one order
 * everywhere and isolated, so Arabic pages can't move the year to the end (ADR 0071).
 */
export function carTitle(car: Pick<Car, "year" | "make" | "model">) {
  return carLabel(car);
}

/**
 * Keeps names like "MX-5" or "Mercedes-Benz" whole when the title wraps. The isolate marks of the
 * label sit on the first and last word, so the whole name is still one island.
 */
export function CarTitle({ car }: { car: Pick<Car, "year" | "make" | "model"> }) {
  const words = carTitle(car).split(" ");
  // Spaces stay outside the no-break spans, so lines can still break between words.
  return (
    <>
      {words.map((word, index) => (
        <Fragment key={index}>
          {index > 0 && " "}
          <span className="nowrap">{word}</span>
        </Fragment>
      ))}
    </>
  );
}

export function CarCard({ car }: { car: Car }) {
  return (
    <Link to={`/cars/${car.id}`} className="car-card">
      <div className="car-card__photo">
        {car.photoUrl ? (
          <img {...photoSources(car.photoUrl, SIZES.card)} alt="" loading="lazy" decoding="async" />
        ) : (
          <Icon name="car" size={44} />
        )}
      </div>
      <div className="car-card__body">
        {car.nickname && (
          <p className="car-card__nickname">
            <bdi>{car.nickname}</bdi>
          </p>
        )}
        <p className="car-card__title">
          <CarTitle car={car} />
        </p>
      </div>
    </Link>
  );
}
