/**
 * AppCar Design System - Colors
 * Premium automotive dark navigation color palette
 */

export const colors = {
  // Primary brand colors
  primary: '#0D1117', // Vibrant Electric Blue
  primaryDark: '#0052CC',
  primaryGlow: 'rgba(0, 102, 255, 0.35)',
  
  // Neutral palette
  white: '#FFFFFF',
  black: '#000000',
  darkNavy: '#0D1117', // Deep Automotive Night
  darkGray: '#161B22', // Surface
  mediumGray: '#8B949E',
  lightGray: '#21262D',
  
  // Semantic colors
  success: '#10B981',
  warning: '#F59E0B',
  error: '#EF4444',
  info: '#38BDF8',
  
  // Text colors
  text: '#FFFFFF',
  textSecondary: '#9CA3AF',
  textInverse: '#0D1117',
  
  // Background & surfaces (Dark Navigation default)
  background: '#0D1117',
  surfaceLight: '#21262D',
  surface: '#161B22',
  surfaceDark: '#0B0E14',
  
  // Border colors
  border: 'rgba(255, 255, 255, 0.1)',
  borderDark: 'rgba(255, 255, 255, 0.16)',
  
  // Dark mode palette
  darkBackground: '#0D1117',
  darkSurface: '#161B22',
  darkSurfaceLight: '#21262D',
  darkText: '#FFFFFF',
  darkTextSecondary: '#9CA3AF',
  darkBorder: 'rgba(255, 255, 255, 0.1)',
} as const;

export type ColorKey = keyof typeof colors;
