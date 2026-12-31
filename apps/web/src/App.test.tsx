import { render, screen } from '@testing-library/react';
import { App } from './App';

describe('App', () => {
  it('renders the TeatPilot AI shell heading and description', () => {
    render(<App />);
    const shell = screen.getByTestId('app-shell');
    expect(shell).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'TeatPilot AI' })).toBeInTheDocument();
    expect(
      screen.getByText('Autonomous AI-powered software testing and quality engineering platform.'),
    ).toBeInTheDocument();
  });
});
