import { createApp } from './app.js';
import { config } from './config.js';

createApp().listen(config.port, (error) => {
  if (error) throw error;
  console.log(`http://localhost:${config.port}`);
});
