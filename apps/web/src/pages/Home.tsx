import { Icon } from "../components/Icon";

/** The feed arrives in sprint 4; until then Home says what is coming and why it is empty. */
export function Home() {
  return (
    <>
      <header className="topbar">
        <span className="wordmark">REVO</span>
      </header>
      <section className="empty" aria-labelledby="home-empty">
        <Icon name="car" size={40} />
        <h1 id="home-empty" className="empty__title">
          Your garage comes first
        </h1>
        <p className="empty__text">
          Soon you can add your car here. Your feed will then show posts and questions from owners of the same
          model.
        </p>
      </section>
    </>
  );
}
