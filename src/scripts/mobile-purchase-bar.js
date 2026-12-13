// The address bar on Android can resize the viewport repeatedly without
// scrolling. Require clearance to enter, but leave only at the actual edge.
export function observeAction(target, change, { top, bottom, full }) {
  const threshold = full ? 0.999 : 0;
  let active = false;
  function observe(clearance, enter) {
    const observer = new IntersectionObserver(entries => {
      const entry = entries[entries.length - 1];
      if (!entry || enter === active) return;
      const inside = entry.isIntersecting && entry.intersectionRatio >= threshold;
      if (inside === enter) {
        active = enter;
        change(active);
      }
    }, { threshold, rootMargin: `-${top}px 0px -${bottom + clearance}px 0px` });
    observer.observe(target);
    return observer;
  }
  const enter = observe(68, true);
  const leave = observe(0, false);
  return () => { enter.disconnect(); leave.disconnect(); };
}

export function purchaseBar(bar, inline) {
  if (!bar || !("IntersectionObserver" in window)) return () => {};
  let target, disconnect, frame;
  function follow(next) {
    if (!next || next === target) return;
    disconnect?.();
    target = next;
    bar.classList.remove("in-place");
    disconnect = observeAction(next, active => {
      if (target === next) bar.classList.toggle("in-place", active);
    }, { top: 100, bottom: 0, full: true });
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
