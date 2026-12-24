// Dernier recours : si un écran plante, un message et un bouton au lieu d'une page blanche. Les
// audios validés sont déjà gardés dans le téléphone.

import { Component, type ReactNode } from 'react';
import { translate } from '../i18n/i18n';
import { MessageScreen } from '../screens/MessageScreen';

export class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  override render() {
    if (!this.state.failed) return this.props.children;
    return (
      <MessageScreen
        icon="attention"
        action={{ label: translate('fr', 'commun.reessayer'), onClick: () => location.reload() }}
      >
        <p>{translate('fr', 'erreur.interne')}</p>
      </MessageScreen>
    );
  }
}
