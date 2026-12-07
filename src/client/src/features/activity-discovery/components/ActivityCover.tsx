import type { ReactNode } from 'react';
import { cn } from '@/libs/cn';
import { categoryTheme, GRAY_FILL } from '../config/categoryTheme';

/** The category gradient with its large decorative icon (no image files). */
export function ActivityCover({ category, gray, iconClass = 'size-40', className, children }: { category: string; gray: boolean; iconClass?: string; className?: string; children?: ReactNode }) {
	const theme = categoryTheme(category);
	return (
		<div className={cn('relative overflow-hidden', gray ? GRAY_FILL : theme.cover, className)}>
			<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="0.9" strokeLinejoin="round" aria-hidden="true" className={cn('absolute -right-4 -bottom-6 text-on-primary opacity-25', iconClass)}>
				<path d={theme.icon} />
			</svg>
			{children}
		</div>
	);
}
