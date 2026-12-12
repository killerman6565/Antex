import { Layout } from "@/components/layout";

export function ModulePlaceholder({ moduleKey, title }: { moduleKey: string; title: string }) {
  return (
    <Layout moduleKey={moduleKey}>
      <div className="mx-auto max-w-xl rounded-lg border bg-white p-8 text-center">
        <h1 className="text-lg font-semibold">{title}</h1>
        <p className="mt-2 text-sm" style={{ color: "var(--ink-4)" }}>
          This module is being merged into the platform and is not available yet.
        </p>
      </div>
    </Layout>
  );
}
