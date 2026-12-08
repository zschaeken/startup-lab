// Een venster of popover dat de rest van de app even uitzet (een "modaal" venster).
// Gebruik: <form class="dialog" use:modal={onclose}>
//
// Wat dit regelt, zodat elk venster zich hetzelfde gedraagt met het toetsenbord:
// - de focus gaat naar het venster (naar het veld met autofocus als er een is)
// - Tab blijft binnen het venster
// - Escape sluit het venster
// - na het sluiten keert de focus terug naar de knop waar je vandaan kwam

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex="0"]';

// Open vensters, het bovenste laatst. Alleen het bovenste luistert naar Escape en Tab.
const stack: HTMLElement[] = [];

function focusable(node: HTMLElement): HTMLElement[] {
  // getClientRects is leeg voor verborgen elementen: die slaan we over.
  return [...node.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((item) => item.getClientRects().length > 0);
}

// De app achter het venster uitzetten: niet aanklikbaar, niet bereikbaar met Tab,
// en een schermlezer leest ze niet meer voor.
function setAppInert(inert: boolean) {
  const app = document.querySelector<HTMLElement>(".app");
  if (app) app.inert = inert;
}

// Tab op het laatste element gaat naar het eerste, Shift+Tab op het eerste naar het laatste.
function keepTabInside(node: HTMLElement, event: KeyboardEvent) {
  const items = focusable(node);
  const active = document.activeElement;
  const first = items[0];
  const last = items[items.length - 1];
  if (!first) {
    event.preventDefault();
    return;
  }
  let target: HTMLElement | null = null;
  if (!node.contains(active)) target = first;
  else if (event.shiftKey && (active === first || active === node)) target = last;
  else if (!event.shiftKey && active === last) target = first;
  if (!target) return;
  event.preventDefault();
  target.focus();
}

export function modal(node: HTMLElement, onclose: () => void) {
  let close = onclose;
  const before = document.activeElement as HTMLElement | null;
  stack.push(node);
  setAppInert(true);

  if (!node.hasAttribute("role")) node.setAttribute("role", "dialog");
  node.setAttribute("aria-modal", "true");
  // Zonder veld met autofocus krijgt het venster zelf de focus. Daarvoor moet het focus kunnen krijgen.
  if (!node.hasAttribute("tabindex")) node.tabIndex = -1;
  (node.querySelector<HTMLElement>("[autofocus]") ?? node).focus();

  function onkeydown(event: KeyboardEvent) {
    if (stack[stack.length - 1] !== node) return;
    if (event.key === "Tab") keepTabInside(node, event);
    // defaultPrevented: iets binnenin (een menu, de datumkiezer) heeft Escape al gebruikt.
    else if (event.key === "Escape" && !event.defaultPrevented) close();
  }

  window.addEventListener("keydown", onkeydown);

  return {
    update(next: () => void) {
      close = next;
    },
    destroy() {
      window.removeEventListener("keydown", onkeydown);
      stack.splice(stack.indexOf(node), 1);
      if (stack.length === 0) setAppInert(false);
      // De knop kan intussen weg zijn (een verwijderde activiteit): dan niets doen.
      if (before?.isConnected) before.focus();
    },
  };
}
