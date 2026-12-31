import { render, screen } from '@testing-library/react';
import { App } from './App';

describe('App', () => {
  it('renders the TeatPilot AI shell heading', () => {
    render(<App />);
    expect(screen.getByTestId('app-shell')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'TeatPilot AI' })).toBeInTheDocument();
  });
});
