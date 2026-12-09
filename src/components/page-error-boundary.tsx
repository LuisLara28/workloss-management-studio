import { AlertTriangle, RotateCcw } from 'lucide-react';
import { Component, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';

interface Props {
  /** Changing this (the page path) clears a previous error. */
  resetKey: string;
  children: ReactNode;
}

/** Keeps the shell usable when one page fails to load or render, and shows what went wrong. */
export class PageErrorBoundary extends Component<Props, { error: Error | null }> {
  override state = { error: null as Error | null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  override componentDidUpdate(prev: Props) {
    if (prev.resetKey !== this.props.resetKey && this.state.error) this.setState({ error: null });
  }

  override render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="p-6">
        <EmptyState icon={AlertTriangle} title="This page could not be shown">
          <span className="block font-mono text-2xs break-all">{this.state.error.message}</span>
          <Button size="sm" className="mt-3" onClick={() => window.location.reload()}>
            <RotateCcw size={12} /> Reload the app
          </Button>
        </EmptyState>
      </div>
    );
  }
}
