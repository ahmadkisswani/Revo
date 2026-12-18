import { Link } from "react-router";

export function Welcome() {
  return (
    <div className="app-frame welcome">
      <div className="welcome__hero">
        <p className="wordmark" aria-hidden="true">
          REVO
        </p>
        <h1 className="welcome__title">
          Your car.
          <br />
          Your people.
        </h1>
        <p className="welcome__text">
          Show your car, ask owners of the same model for help, and see what they are building.
        </p>
      </div>
      <div className="stripe" aria-hidden="true" />
      <div className="welcome__actions">
        <Link to="/sign-up" className="button button--primary button--block">
          Create your account
        </Link>
        <Link to="/sign-in" className="button button--block">
          I already have one
        </Link>
      </div>
    </div>
  );
}
