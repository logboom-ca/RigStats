import React from 'react';

interface ViewLoadingSkeletonProps {
  variant?: 'page' | 'section' | 'drawer' | 'modal';
}

export const ViewLoadingSkeleton: React.FC<ViewLoadingSkeletonProps> = ({
  variant = 'page',
}) => {
  if (variant === 'modal') {
    return (
      <div
        role="status"
        aria-label="Loading dialog"
        className="fixed inset-0 z-50 flex items-center justify-center bg-[#181A18]/45 backdrop-blur-[2px] p-4"
      >
        <div className="w-full max-w-md rounded-2xl bg-[#F7F5F0] dark:bg-[#242825] border border-[#D4CEC2] dark:border-[#343A35] p-5 shadow-xl space-y-4 animate-pulse">
          <div className="flex items-center justify-between gap-3">
            <div className="h-5 w-44 rounded bg-[#DFD9CE] dark:bg-[#303632]" />
            <div className="h-7 w-7 rounded-lg bg-[#E3DED4] dark:bg-[#2E332F]" />
          </div>
          <div className="space-y-2.5">
            <div className="h-10 rounded-lg bg-[#EBE7DF] dark:bg-[#1E211F]" />
            <div className="h-10 rounded-lg bg-[#EBE7DF] dark:bg-[#1E211F]" />
            <div className="h-16 rounded-lg bg-[#EBE7DF] dark:bg-[#1E211F]" />
          </div>
          <div className="flex justify-end gap-2 pt-1">
            <div className="h-9 w-20 rounded-lg bg-[#E3DED4] dark:bg-[#2E332F]" />
            <div className="h-9 w-24 rounded-lg bg-[#DFD9CE] dark:bg-[#343A35]" />
          </div>
        </div>
      </div>
    );
  }

  if (variant === 'drawer') {
    return (
      <div
        role="status"
        aria-label="Loading panel"
        className="space-y-4 py-2 animate-pulse"
      >
        <div className="h-10 rounded-lg bg-[#E3DED4] dark:bg-[#2E332F] w-full" />
        <div className="grid grid-cols-2 gap-3">
          <div className="h-10 rounded-lg bg-[#E3DED4] dark:bg-[#2E332F]" />
          <div className="h-10 rounded-lg bg-[#E3DED4] dark:bg-[#2E332F]" />
        </div>
        <div className="h-24 rounded-lg bg-[#E3DED4] dark:bg-[#2E332F] w-full" />
        <div className="h-10 rounded-lg bg-[#E3DED4] dark:bg-[#2E332F] w-2/3" />
      </div>
    );
  }

  if (variant === 'section') {
    return (
      <div
        role="status"
        aria-label="Loading section"
        className="min-h-[260px] rounded-xl bg-[#F7F5F0] dark:bg-[#242825] border border-[#D4CEC2] dark:border-[#343A35] p-5 space-y-4 animate-pulse"
      >
        <div className="flex items-center justify-between gap-4">
          <div className="h-5 w-44 rounded bg-[#E3DED4] dark:bg-[#2E332F]" />
          <div className="h-8 w-24 rounded-lg bg-[#E3DED4] dark:bg-[#2E332F]" />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="h-20 rounded-lg bg-[#EBE7DF] dark:bg-[#1E211F]" />
          <div className="h-20 rounded-lg bg-[#EBE7DF] dark:bg-[#1E211F]" />
          <div className="h-20 rounded-lg bg-[#EBE7DF] dark:bg-[#1E211F]" />
        </div>
        <div className="h-24 rounded-lg bg-[#EBE7DF] dark:bg-[#1E211F]" />
      </div>
    );
  }

  return (
    <div
      role="status"
      aria-label="Loading view"
      className="min-h-[60vh] space-y-5 animate-pulse"
    >
      {/* Header row */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="space-y-2">
          <div className="h-6 w-48 rounded-md bg-[#DFD9CE] dark:bg-[#2C312D]" />
          <div className="h-3.5 w-64 rounded bg-[#E5E0D6] dark:bg-[#262B27]" />
        </div>
        <div className="h-9 w-32 rounded-lg bg-[#DFD9CE] dark:bg-[#2C312D]" />
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        {[0, 1, 2, 3].map((idx) => (
          <div
            key={idx}
            className="h-24 rounded-xl bg-[#F7F5F0] dark:bg-[#242825] border border-[#D4CEC2] dark:border-[#343A35] p-4 space-y-2.5"
          >
            <div className="h-3 w-20 rounded bg-[#E3DED4] dark:bg-[#2E332F]" />
            <div className="h-6 w-28 rounded bg-[#DFD9CE] dark:bg-[#343A35]" />
          </div>
        ))}
      </div>

      {/* Main Content Card */}
      <div className="rounded-xl bg-[#F7F5F0] dark:bg-[#242825] border border-[#D4CEC2] dark:border-[#343A35] p-5 space-y-3.5">
        <div className="h-4 w-40 rounded bg-[#E3DED4] dark:bg-[#2E332F]" />
        <div className="h-36 rounded-lg bg-[#EBE7DF] dark:bg-[#1E211F]" />
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="h-16 rounded-lg bg-[#EBE7DF] dark:bg-[#1E211F]" />
          <div className="h-16 rounded-lg bg-[#EBE7DF] dark:bg-[#1E211F]" />
        </div>
      </div>
    </div>
  );
};
