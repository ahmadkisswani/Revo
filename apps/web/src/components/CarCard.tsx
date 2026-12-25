import { carLabel, carName, type Car } from "@revo/contracts";
import { Fragment } from "react";
import { Link } from "react-router";
import { Icon } from "./Icon";
import { SIZES, photoSources } from "../lib/photos";

/**
 * The car's name as plain text for a `<select>` option: the shared `carLabel`, one order everywhere,
 * with invisible isolate marks so Arabic pages can't move the year to the end (ADR 0071).
 */
export function carTitle(car: Pick<Car, "year" | "make" | "model">) {
  return carLabel(car);
}

/**
 * The car's name on screen: one isolated island (`<bdi>`, so copying gives plain words), and names
 * like "MX-5" or "Mercedes-Benz" stay whole when the title wraps.
 */
export function CarTitle({ car }: { car: Pick<Car, "year" | "make" | "model"> }) {
  const words = carName(car).split(/\s+/);
  // Spaces stay outside the no-break spans, so lines can still break between words.
  return (
    <bdi>
      {words.map((word, index) => (
        <Fragment key={index}>
          {index > 0 && " "}
          <span className="nowrap">{word}</span>
        </Fragment>
      ))}
    </bdi>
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
