// Settings filled in by the developer before publishing.
// googleClientId: the OAuth client ID ("Web application" type) from Google Cloud Console, used for the
// optional Gmail reminders. Empty = the Gmail option shows as not available. See README → Gmail reminders.
self.KLASRUMI_CONFIG = {
  // Google Cloud project "klasrumi", client "Klasrumi extension" (Web application).
  // Redirect URIs: store id fjenidhdmekhamcdldcgfdjcclcpkghc and unpacked id gkhdngocmjmeoghijgbklnlabeoofhmk.
  // Students Notes server (server/ in this project), e.g. https://klasrumi-api.<account>.workers.dev. Empty = board off.
  apiBase: 'https://klasrumi-api.lasha-zhizhiashvili1.workers.dev',
  googleClientId: '413944193179-61q9v6j4huuvta3abdn6g06p5lk2evsq.apps.googleusercontent.com',
  // Google Classroom (src/gclass.js): its own Google project "klasrumi-test", so the main one's check by Google isn't touched.
  gclassClientId: '894472127611-rmrev42eun73t3e1l0p7nsashv9c0ih5.apps.googleusercontent.com',
  gclassPublic: false, // true once Google has checked it: then every student sees the button
};
