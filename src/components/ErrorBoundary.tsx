import React from 'react';
import { EtopupLogo } from './EtopupLogo';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error.message || "Une erreur inattendue s'est produite.",
    };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#09090B] text-zinc-100 flex items-center justify-center p-6">
          <div className="max-w-lg w-full bg-[#111216] border border-amber-500/30 rounded-xl p-6 space-y-4">
            <EtopupLogo variant="header" />
            <h1 className="font-display text-xl font-bold text-amber-400">
              Erreur d'application E-TOPUP
            </h1>
            <p className="text-sm text-zinc-300 leading-relaxed">
              Une interruption s'est produite lors du traitement des données. Vos données locales restent intactes.
            </p>
            <pre className="text-xs font-mono bg-zinc-950 border border-zinc-800 rounded-lg p-3 text-zinc-400 overflow-x-auto max-h-40">
              {this.state.message}
            </pre>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-4 py-2 bg-amber-500 text-zinc-950 font-semibold text-sm rounded-lg hover:bg-amber-400 transition-colors"
            >
              Recharger l'application
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
