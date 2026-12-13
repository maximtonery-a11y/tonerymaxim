// The inline action owns the hand-off. Its box stays in flow at all times.
export function purchaseBar(bar, inline) {
  if (!bar || !("IntersectionObserver" in window)) return () => {};
  let target;
  let frame;
  const observer = new IntersectionObserver(
    ([entry]) => {
      if (entry.target === target)
        bar.classList.toggle("in-place", entry.intersectionRatio >= 0.999);
    },
    { threshold: [0, 0.999, 1], rootMargin: "-100px 0px 0px" },
  );
  function follow(next) {
    if (!next || next === target) return;
    observer.disconnect();
    target = next;
    bar.classList.remove("in-place");
    observer.observe(target);
  }
  follow(inline);
  function keyboard() {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      const field = document.activeElement?.matches(
        "textarea,input:not([type=checkbox],[type=radio],[type=button])",
      );
      const small =
        window.visualViewport && visualViewport.height < innerHeight - 100;
      bar.classList.toggle(
        "typing",
        !!field && (small || matchMedia("(pointer:coarse)").matches),
      );
    });
  }
  document.addEventListener("focusin", keyboard);
  document.addEventListener("focusout", keyboard);
  window.visualViewport?.addEventListener("resize", keyboard);
  return follow;
}
