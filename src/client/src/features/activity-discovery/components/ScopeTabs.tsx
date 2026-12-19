'use client';

import { useTranslations } from 'next-intl';
import { useEffect, useRef, type KeyboardEvent } from 'react';
import { cn } from '@/libs/cn';
import type { Scope } from '../lib/filters';

export const scopeTabId = (base: string, scope: Scope) => `${base}-scope-${scope || 'all'}`;

/**
 * Which list the student is looking at: one segmented control with exactly one tab selected (WAI-ARIA tabs, automatic activation).
 * Arrow keys, Home and End move between tabs; on a phone the row scrolls sideways and keeps the selected tab in view.
 */
export function ScopeTabs({
	idBase,
	scopes,
	value,
	onChange,
	counts,
	panelId,
}: {
	idBase: string;
	scopes: Scope[];
	value: Scope;
	onChange: (scope: Scope) => void;
	/** Shown only when cheaply known; null hides every count. */
	counts: Record<Scope, number> | null;
	panelId: string;
}) {
	const t = useTranslations('discovery.card');
	const refs = useRef(new Map<Scope, HTMLButtonElement>());

	useEffect(() => {
		refs.current.get(value)?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
	}, [value]);

	function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
		const at = scopes.indexOf(value);
		const next =
			event.key === 'ArrowRight' ? scopes[(at + 1) % scopes.length]
			: event.key === 'ArrowLeft' ? scopes[(at - 1 + scopes.length) % scopes.length]
			: event.key === 'Home' ? scopes[0]
			: event.key === 'End' ? scopes[scopes.length - 1]
			: undefined;
		if (next === undefined) return;
		event.preventDefault();
		onChange(next);
		refs.current.get(next)?.focus();
	}

	return (
		<div role="tablist" aria-label={t('scopeLabel')} onKeyDown={onKeyDown} className="flex max-w-full gap-1 overflow-x-auto rounded-[14px] bg-surface-muted p-1 [scrollbar-width:none] sm:w-fit">
			{scopes.map((scope) => {
				const selected = scope === value;
				return (
					<button
						key={scope || 'all'}
						ref={(element) => {
							if (element) refs.current.set(scope, element);
							else refs.current.delete(scope);
						}}
						type="button"
						role="tab"
						id={scopeTabId(idBase, scope)}
						aria-selected={selected}
						aria-controls={panelId}
						tabIndex={selected ? 0 : -1}
						onClick={() => onChange(scope)}
						className={cn(
							'inline-flex min-h-11 shrink-0 items-center gap-2 rounded-[10px] px-4 text-sm font-semibold whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus-ring motion-reduce:transition-none sm:min-h-9',
							selected ? 'bg-primary text-on-primary shadow-xs' : 'text-text hover:bg-surface',
						)}
					>
						{t(`chip.${scope || 'all'}`)}
						{counts ? (
							<span className={cn('min-w-6 rounded-pill px-1.5 text-center text-xs font-bold tabular-nums', selected ? 'bg-on-primary/20 text-on-primary' : 'bg-surface text-text-muted')}>{counts[scope]}</span>
						) : null}
					</button>
				);
			})}
		</div>
	);
}
