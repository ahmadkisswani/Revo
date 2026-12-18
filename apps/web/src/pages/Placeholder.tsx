export function Placeholder({ title, text }: { title: string; text: string }) {
  return (
    <>
      <header className="topbar">
        <h1 style={{ fontSize: 20 }}>{title}</h1>
      </header>
      <section className="empty">
        <p className="empty__text">{text}</p>
      </section>
    </>
  );
}
