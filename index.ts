import { displayDate, displayDateOnly } from './lib-date';
import { registerRootComponent } from 'expo';

import App from './App';
import React from 'react';
import { ErrorBoundary } from './components/ErrorBoundary';

function RootWithErrorBoundary() {
  return React.createElement(ErrorBoundary, null, React.createElement(App));
}

registerRootComponent(RootWithErrorBoundary);