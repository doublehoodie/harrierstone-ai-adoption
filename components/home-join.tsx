/** A still dotted band between two homepage sections. */
export function HomeJoin({ from, to }: { from: "dark" | "light"; to: "dark" | "light" }) {
  const color = (tone: "dark" | "light") => (tone === "dark" ? "#0a0a0a" : "#ffffff")
  return (
    <div
      className="home-join"
      style={{ background: `linear-gradient(to bottom, ${color(from)}, ${color(to)})` }}
      aria-hidden
    >
      <span />
      <span />
      <span />
    </div>
  )
}
