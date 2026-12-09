module.exports = {
  testEnvironment: 'node',
  testMatch: ['<rootDir>/tests/ghost/**/*.test.ts', '<rootDir>/tests/run/**/*.test.ts', '<rootDir>/tests/guild/**/*.test.ts', '<rootDir>/tests/auth/**/*.test.ts'],
  transform: { '^.+\\.tsx?$': '<rootDir>/scripts/jest-typescript.cjs' },
  moduleNameMapper: { '^@/(.*)$': '<rootDir>/$1' },
  maxWorkers: 2,
};
