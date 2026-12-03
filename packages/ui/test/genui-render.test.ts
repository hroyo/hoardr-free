import { describe, expect, it } from "vitest";
import { createElement, type ReactNode } from "react";
import TestRenderer from "react-test-renderer";
import { createLibrary, defineComponent, Renderer } from "@openuidev/react-lang";
import type { ComponentRenderProps, ComponentRenderer } from "@openuidev/react-lang";
import {
  Button,
  Chip,
  genuiComponents,
  KeeperCard,
  KeeperListing,
  Metric,
  ReceiptRow,
  Sheet,
  Stack,
  Text,
  type GenuiComponentName
} from "@hoardr/ui";

// Proof that @openuidev/react-lang drives our primitives off-DOM:
// rendered via react-test-renderer (a non-DOM React host, like RN's).
// The package also ships a dedicated "react-native" export condition
// (dist/index.native.*) which Metro resolves in apps/mobile.
//
// The Lang runtime contract (verified against dist): the renderer does
// NOT spread props — it calls component({props, renderNode, statementId}).
// `props` is the Zod-evaluated object; children arrive as ElementNodes
// inside props and are materialized via renderNode(). This adapt()
// wrapper is the reference adapter both apps copy (plan 06 / plan 07).

const adapt =
  (Primitive: (props: any) => ReactNode): ComponentRenderer<any> =>
    ({ props, renderNode }: ComponentRenderProps<any, ReactNode>) => {
      const { children, ...rest } = (props ?? {}) as Record<string, unknown>;
      return createElement(Primitive as any, rest, renderNode(children));
    };

const primitives: Record<GenuiComponentName, ComponentRenderer<any>> = {
  Stack: adapt(Stack),
  Text: adapt(Text),
  Metric: adapt(Metric),
  Chip: adapt(Chip),
  ReceiptRow: adapt(ReceiptRow),
  KeeperCard: adapt(KeeperCard),
  KeeperListing: adapt(KeeperListing),
  Button: adapt(Button),
  Sheet: adapt(Sheet)
};

const library = createLibrary({
  root: "Stack",
  components: genuiComponents.map((entry) =>
    defineComponent({
      name: entry.name,
      description: entry.description,
      props: entry.props,
      component: primitives[entry.componentName]
    })
  )
});

const render = async (response: string) => {
  const errors: unknown[] = [];
  let tree!: TestRenderer.ReactTestRenderer;
  await TestRenderer.act(async () => {
    tree = TestRenderer.create(
      createElement(Renderer, {
        response,
        library,
        onError: (e: unknown[]) => errors.push(...e)
      })
    );
  });
  return { errors, json: tree.toJSON() };
};

describe("genui render proof (react-lang off-DOM)", () => {
  it("renders a Metric nested in a Stack from an OpenUI Lang program", async () => {
    const { json, errors } = await render(
      'metric = Metric("scanned", 94, "scan")\nroot = Stack([metric])'
    );
    expect(errors).toEqual([]);
    const serialized = JSON.stringify(json);
    expect(serialized).toContain("scanned");
    expect(serialized).toContain("94");
  });

  it("surfaces an error for a component outside the vocabulary", async () => {
    const { errors } = await render('root = Stack([x])\nx = Carousel("a", "b")');
    expect(errors.length).toBeGreaterThan(0);
  });
});
