import React from 'react';

interface BackgroundFlowProps {
  variant?: 'home' | 'workspace';
}

export const BackgroundFlow: React.FC<BackgroundFlowProps> = ({ variant = 'workspace' }) => {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 overflow-hidden z-0 select-none"
    >
      {/* Subtle tactile dot matrix masked gently toward edges */}
      <div
        className="absolute inset-0 opacity-45"
        style={{
          backgroundImage: 'radial-gradient(rgba(11, 46, 43, 0.14) 1px, transparent 1px)',
          backgroundSize: '26px 26px',
          maskImage: 'radial-gradient(ellipse 85% 75% at 50% 35%, black 35%, transparent 100%)',
          WebkitMaskImage:
            'radial-gradient(ellipse 85% 75% at 50% 35%, black 35%, transparent 100%)',
        }}
      />

      {/* Soft layered emerald & mint atmospheric washes */}
      <div
        className={`absolute -top-40 right-[-8%] rounded-full blur-3xl ${
          variant === 'home'
            ? 'w-[680px] h-[680px] bg-emerald-400/15'
            : 'w-[540px] h-[540px] bg-emerald-400/12'
        }`}
      />
      <div className="absolute top-[28%] -left-32 w-[500px] h-[500px] rounded-full bg-teal-300/12 blur-3xl" />
      <div className="absolute -bottom-36 right-[18%] w-[560px] h-[560px] rounded-full bg-emerald-500/10 blur-3xl" />
    </div>
  );
};
