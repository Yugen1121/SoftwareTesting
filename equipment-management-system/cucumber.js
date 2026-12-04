const profile = (tags, report) => ({
  paths: ['test/BlackBox/features/**/*.feature'],
  require: ['test/BlackBox/support/**/*.js', 'test/BlackBox/step_definitions/**/*.js'],
  format: ['progress', `html:coverage/bdd/${report}.html`],
  tags
});

module.exports = {
  default: profile('not @known-defect and not @needs-clarification', 'cucumber-report'),
  smoke: profile('@smoke and not @known-defect', 'smoke-report'),
  defects: profile('@known-defect', 'known-defects-report'),
  clarify: profile('@needs-clarification', 'needs-clarification-report')
};
