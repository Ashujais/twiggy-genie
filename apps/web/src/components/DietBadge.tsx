import type { UserDiet } from '@/lib/types';

export function VegIndicator({ vegType }: { vegType: string }) {
  const color =
    vegType === 'veg'
      ? 'border-herb-600 text-herb-600'
      : vegType === 'egg'
        ? 'border-amber-600 text-amber-600'
        : 'border-red-600 text-red-600';
  const dot =
    vegType === 'veg' ? 'bg-herb-600' : vegType === 'egg' ? 'bg-amber-600' : 'bg-red-600';

  return (
    <span
      title={vegType}
      className={`inline-flex h-4 w-4 items-center justify-center rounded-[4px] border-[1.5px] ${color} shrink-0`}
    >
      <span className={`h-2 w-2 rounded-full ${dot}`} />
    </span>
  );
}

export function DietPill({ diet }: { diet: UserDiet }) {
  const styles: Record<UserDiet, string> = {
    veg: 'bg-herb-50 text-herb-700 border-herb-500/25',
    jain: 'bg-emerald-50 text-emerald-800 border-emerald-500/30',
    eggetarian: 'bg-amber-50 text-amber-800 border-amber-500/30',
    nonveg: 'bg-rose-50 text-rose-800 border-rose-500/25',
  };
  const labels: Record<UserDiet, string> = {
    veg: 'Vegetarian',
    jain: 'Jain Strict',
    eggetarian: 'Eggetarian',
    nonveg: 'Non-Veg',
  };
  return (
    <span
      className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold border ${styles[diet]}`}
    >
      {labels[diet]}
    </span>
  );
}
