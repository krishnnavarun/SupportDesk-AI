import { Sparkles } from "lucide-react";

export default function PlaceholderPage({ title, phase, description }) {
  return (
    <div className="mx-auto flex max-w-2xl flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-white p-12 text-center dark:border-slate-700 dark:bg-slate-900/50">
      <div className="rounded-full bg-blue-50 p-3 text-blue-600 dark:bg-blue-950 dark:text-blue-400">
        <Sparkles className="h-6 w-6" />
      </div>
      <span className="mt-4 rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
        Coming in {phase}
      </span>
      <h2 className="mt-3 text-2xl font-bold">{title}</h2>
      <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">{description}</p>
    </div>
  );
}
