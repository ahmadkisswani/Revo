import type { Car } from "@revo/contracts";
import { Fragment } from "react";
import { Link } from "react-router";
import { Icon } from "./Icon";
import { SIZES, photoSources } from "../lib/photos";

export function carTitle(car: Pick<Car, "year" | "make" | "model">) {
  return `${car.year} ${car.make} ${car.model}`;
}

/** Keeps names like "MX-5" or "Mercedes-Benz" whole when the title wraps. */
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
          <p className="car-card__nickname" dir="auto">
            {car.nickname}
          </p>
        )}
        <p className="car-card__title" dir="auto">
          <CarTitle car={car} />
        </p>
      </div>
    </Link>
  );
}
