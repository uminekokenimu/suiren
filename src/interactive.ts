/**
 * Browser helper for diagrams placed in a page (DD-027).
 *
 * The core renders SVG strings and never touches the DOM. This module is the
 * one place that does, so it is published separately as
 * `suiren/interactive` and is never imported by the core.
 */

/** A node the user clicked or activated with the keyboard. */
export interface NodeEventDetail {
  /** Node ID in the form "ALIAS:Name" */
  readonly id: string;
  /** Lane alias */
  readonly lane: string;
  /** The aliases of every lane the node lies across (DD-124), in the order of the lanes; its one lane otherwise */
  readonly lanes: readonly string[];
  /** Node name */
  readonly label: string;
  /** Link target, if the node has one */
  readonly link: string | null;
  /** The node's `<g class="suiren-node-group">` element */
  readonly element: Element;
}

/** An arrow the user clicked. */
export interface EdgeEventDetail {
  /** Source node ID */
  readonly from: string;
  /** Target node ID */
  readonly to: string;
  /** Arrow label, if any */
  readonly label: string | null;
  /** The arrow's `<g class="suiren-edge-group">` element */
  readonly element: Element;
}

/** Callbacks for {@link attachInteractions}. */
export interface InteractionHandlers {
  /** Called when a node is clicked, or focused and Enter or Space is pressed */
  readonly onNodeClick?: (node: NodeEventDetail, event: Event) => void;
  /** Called when an arrow is clicked */
  readonly onEdgeClick?: (edge: EdgeEventDetail, event: Event) => void;
}

/**
 * Describes a node group element.
 *
 * @param group - A `.suiren-node-group` element
 * @returns The node's details
 */
function nodeDetail(group: Element): NodeEventDetail {
  const id = group.getAttribute("data-id") ?? "";
  const colon = id.indexOf(":");
  const across = group.getAttribute("data-lanes");
  return {
    id,
    lane: id.slice(0, colon),
    lanes: across ? across.split(" ") : [id.slice(0, colon)],
    label: id.slice(colon + 1),
    link: group.querySelector("a")?.getAttribute("href") ?? null,
    element: group,
  };
}

/** Where keyboard focus came from, per diagram, for moving to alternatives. */
interface Visit {
  /** Key of the step that has focus */
  readonly at: string;
  /** Key of the step it was reached from */
  readonly from: string;
  /** Reached by moving forward (from a step before it) or back */
  readonly forward: boolean;
}

/**
 * The steps before and after each step of a diagram, from its arrow groups:
 * arrows along the flow first, then loop-back arrows (which carry no
 * `data-path`, DD-031).
 */
function neighbors(svg: Element): { next: Map<string, string[]>; prev: Map<string, string[]> } {
  const next = new Map<string, string[]>();
  const prev = new Map<string, string[]>();
  const edges = [...svg.querySelectorAll(".suiren-edge-group")];
  const ordered = [...edges.filter((e) => e.hasAttribute("data-path")), ...edges.filter((e) => !e.hasAttribute("data-path"))];
  for (const edge of ordered) {
    const from = edge.getAttribute("data-from");
    const to = edge.getAttribute("data-to");
    if (!from || !to || from === to) continue;
    if (!next.has(from)) next.set(from, []);
    if (!prev.has(to)) prev.set(to, []);
    if (!next.get(from)!.includes(to)) next.get(from)!.push(to);
    if (!prev.get(to)!.includes(from)) prev.get(to)!.push(from);
  }
  return { next, prev };
}

/**
 * Moves keyboard focus along the flow (DD-045): forward to the first step
 * after the focused one, back to the first step before it, or sideways to
 * the next or previous alternative (the other steps after the step it was
 * reached from, such as the branches of a decision). With vertical lanes
 * forward is Down and sideways is Left/Right; with horizontal lanes forward
 * is Right and sideways is Up/Down.
 *
 * @returns true when the key was a navigation key for this step
 */
function navigate(key: string, group: Element, visits: WeakMap<Element, Visit>): boolean {
  const svg = group.closest("svg");
  const at = group.getAttribute("data-key");
  if (!svg || !at) return false;
  const horizontal = svg.getAttribute("data-orientation") === "horizontal";
  const keys = horizontal
    ? { forward: "ArrowRight", back: "ArrowLeft", sideNext: "ArrowDown", sidePrev: "ArrowUp" }
    : { forward: "ArrowDown", back: "ArrowUp", sideNext: "ArrowRight", sidePrev: "ArrowLeft" };
  if (![keys.forward, keys.back, keys.sideNext, keys.sidePrev].includes(key)) return false;
  const { next, prev } = neighbors(svg);
  let target: string | undefined;
  let visit: Visit | undefined;
  if (key === keys.forward || key === keys.back) {
    const forward = key === keys.forward;
    target = (forward ? next : prev).get(at)?.[0];
    if (target) visit = { at: target, from: at, forward };
  } else {
    // Alternatives: the other steps reached the same way as this one
    const known = visits.get(svg);
    const from = known && known.at === at ? known : { at, from: prev.get(at)?.[0] ?? "", forward: true };
    const siblings = (from.forward ? next : prev).get(from.from) ?? [];
    const k = siblings.indexOf(at);
    if (siblings.length > 1 && k >= 0) {
      target = siblings[(k + (key === keys.sideNext ? 1 : siblings.length - 1)) % siblings.length];
      visit = { ...from, at: target };
    }
  }
  if (target && visit && focusStep(svg, target)) visits.set(svg, visit);
  return true;
}

/**
 * Focuses a step, which scrolls it into view and traces its path.
 *
 * @returns true when the step could take focus
 */
function focusStep(svg: Element, key: string): boolean {
  const step = svg.querySelector(`[data-key="${key}"]`);
  // A linked step is focused through its link
  const focusable = step?.hasAttribute("tabindex") ? step : step?.querySelector("a");
  if (!focusable) return false;
  (focusable as unknown as { focus: () => void }).focus();
  return true;
}

/**
 * Moves to the other end of a connector (DD-049) whose tag was activated.
 *
 * @returns true when the target was a connector tag
 */
function followConnector(target: Element | null, root: Element): boolean {
  const tag = target?.closest(".suiren-connector");
  const svg = tag?.closest("svg");
  const to = tag?.getAttribute("data-to");
  if (!tag || !svg || !to || !root.contains(tag)) return false;
  focusStep(svg, to);
  return true;
}

/**
 * Makes a rendered diagram report clicks on its nodes and arrows.
 *
 * Render with `interactive: true` as well to get hover highlighting, path
 * tracing on focus, and focusable nodes; this function only adds the
 * events, Escape on a focused step clears its traced path, and the arrow
 * keys move focus along the flow (DD-045): forward and back to the steps
 * after and before, sideways to alternatives (Down/Up and Left/Right with
 * vertical lanes, Right/Left and Down/Up with horizontal ones). Clicking a
 * connector's tag (screen mode, DD-049), or Enter or Space on it, moves
 * focus to the step at the arrow's other end.
 * Clicking a linked node still follows its link unless the handler calls
 * `event.preventDefault()`.
 *
 * @param root - The diagram's `<svg>` element, or an element containing it
 * @param handlers - Callbacks for node and arrow clicks
 * @returns A function that removes the listeners again
 *
 * @example
 * ```typescript
 * import { render } from "suiren";
 * import { attachInteractions } from "suiren/interactive";
 *
 * container.innerHTML = render(source, { interactive: true });
 * const detach = attachInteractions(container, {
 *   onNodeClick: (node) => console.log(node.lane, node.label),
 * });
 * ```
 */
export function attachInteractions(root: Element, handlers: InteractionHandlers): () => void {
  const keyToId = (svg: Element | null, key: string | null): string =>
    svg?.querySelector(`[data-key="${key}"]`)?.getAttribute("data-id") ?? "";

  const onClick = (event: Event): void => {
    const target = event.target as Element | null;
    if (followConnector(target, root)) return;
    const node = target?.closest(".suiren-node-group");
    if (node && root.contains(node)) {
      handlers.onNodeClick?.(nodeDetail(node), event);
      return;
    }
    const edge = target?.closest(".suiren-edge-group");
    if (edge && root.contains(edge)) {
      const svg = edge.closest("svg");
      handlers.onEdgeClick?.(
        {
          from: keyToId(svg, edge.getAttribute("data-from")),
          to: keyToId(svg, edge.getAttribute("data-to")),
          label: edge.querySelector(".suiren-edge-label")?.textContent ?? null,
          element: edge,
        },
        event
      );
    }
  };

  const visits = new WeakMap<Element, Visit>();
  const onKeyDown = (event: Event): void => {
    const key = (event as KeyboardEvent).key;
    const target = event.target as Element | null;
    const step = target?.closest(".suiren-node-group");
    if (key.startsWith("Arrow") && step && root.contains(step)) {
      // Follow the flow with the arrow keys instead of scrolling the page
      if (navigate(key, step, visits)) event.preventDefault();
      return;
    }
    if (key === "Escape") {
      // Clear a traced path (DD-031): the trace follows keyboard focus
      const focused = target?.closest(".suiren-node-group");
      if (focused && root.contains(focused)) (target as unknown as { blur?: () => void }).blur?.();
      return;
    }
    if (key !== "Enter" && key !== " ") return;
    if (target?.classList.contains("suiren-connector") && followConnector(target, root)) {
      event.preventDefault();
      return;
    }
    // Links handle Enter themselves; only plain focusable nodes need this
    if (!target?.classList.contains("suiren-node-group") || !root.contains(target)) return;
    event.preventDefault();
    handlers.onNodeClick?.(nodeDetail(target), event);
  };

  root.addEventListener("click", onClick);
  root.addEventListener("keydown", onKeyDown);
  return () => {
    root.removeEventListener("click", onClick);
    root.removeEventListener("keydown", onKeyDown);
  };
}
