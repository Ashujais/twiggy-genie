export * from './constants.js';
export * from './guardrails.js';
export * from './eta-pricing.js';
export * from './schemas.js';
export * from './logger.js';

export class AppError extends Error {
  public readonly statusCode: number;
  public readonly code: string;
  public readonly details?: Record<string, unknown>;

  constructor(
    statusCode: number,
    code: string,
    message: string,
    details?: Record<string, unknown>
  ) {
    super(message);
    this.name = 'AppError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

export function getTimeOfDayMeal(date: Date = new Date()): {
  meal: 'breakfast' | 'lunch' | 'snacks' | 'dinner' | 'late-night';
  greeting: string;
  suggestedCuisines: string[];
} {
  // Compute IST hour (UTC+5:30) consistently for India food delivery
  const istMinutes = (date.getUTCHours() * 60 + date.getUTCMinutes() + 330) % 1440;
  const hour = Math.floor(istMinutes / 60);

  if (hour >= 6 && hour < 11) {
    return {
      meal: 'breakfast',
      greeting: 'Good morning',
      suggestedCuisines: ['South Indian', 'Healthy'],
    };
  }
  if (hour >= 11 && hour < 16) {
    return {
      meal: 'lunch',
      greeting: 'Good afternoon',
      suggestedCuisines: ['Biryani', 'North Indian', 'South Indian', 'Healthy'],
    };
  }
  if (hour >= 16 && hour < 19) {
    return {
      meal: 'snacks',
      greeting: 'Good evening',
      suggestedCuisines: ['Street Food', 'Desserts', 'Chinese'],
    };
  }
  if (hour >= 19 && hour < 23) {
    return {
      meal: 'dinner',
      greeting: 'Good evening',
      suggestedCuisines: ['North Indian', 'Biryani', 'Chinese', 'Seafood'],
    };
  }
  return {
    meal: 'late-night',
    greeting: 'Late-night cravings',
    suggestedCuisines: ['Biryani', 'Chinese', 'Street Food', 'Desserts'],
  };
}
