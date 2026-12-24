import { Component } from '@angular/core';
import { injectAutoLogout } from '../oidc';

@Component({
  selector: 'app-auto-logout-warning-overlay',
  template: `
    @if (autoLogoutState(); as state) { @if (state.shouldDisplayWarning) {
    <div
      class="session-overlay"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="session-heading"
    >
      <div>
        <h2 id="session-heading">Are you still there?</h2>
        <p>You will be logged out in {{ state.secondsLeftBeforeAutoLogout }} seconds.</p>
      </div>
    </div>
    } }
  `,
})
export class AutoLogoutWarningOverlay {
  readonly autoLogoutState = injectAutoLogout({
    warnUserSecondsBeforeAutoLogout: 30,
    returnToUrl: () => `/inactivity-logout?return_url=${encodeURIComponent(location.href)}`,
  });
}
