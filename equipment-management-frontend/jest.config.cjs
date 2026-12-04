module.exports = {
  testEnvironment: 'jsdom',
  setupFilesAfterEnv: ['<rootDir>/src/test/setup.js'],
  testMatch: ['<rootDir>/src/test/**/*.test.{js,jsx}'],
  transform: { '^.+\.[jt]sx?$': 'babel-jest' }
};
