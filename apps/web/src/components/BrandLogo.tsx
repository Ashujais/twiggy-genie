import { Sparkles } from 'lucide-react';

export function BrandLogo({ size = 'md' }: { size?: 'sm' | 'md' | 'lg' }) {
  const iconBox =
    size === 'sm' ? 'h-8 w-8 rounded-xl' : size === 'lg' ? 'h-11 w-11 rounded-2xl' : 'h-9 w-9 rounded-xl';
  const textCls =
    size === 'sm' ? 'text-base' : size === 'lg' ? 'text-2xl' : 'text-lg';
  return (
    <div className="inline-flex items-center gap-2.5 select-none">
      <div
        className={`${iconBox} bg-gradient-to-br from-saffron-500 to-saffron-700 text-white flex items-center justify-center shadow-glow`}
      >
        <Sparkles className={size === 'lg' ? 'h-5 w-5' : 'h-4 w-4'} strokeWidth={2.4} />
      </div>
      <div className="leading-none">
        <span className={`${textCls} font-extrabold tracking-tight text-ink-900`}>
          Twiggy
        </span>
        <span className={`${textCls} font-display italic font-semibold text-saffron-600 ml-1`}>
          Genie
        </span>
      </div>
    </div>
  );
}
