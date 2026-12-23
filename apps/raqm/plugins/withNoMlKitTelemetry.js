const { withAndroidManifest } = require('expo/config-plugins');

const SERVICE = 'com.google.android.datatransport.runtime.backends.TransportBackendDiscovery';

// Removes DataTransport's upload backend so ML Kit cannot send usage metrics.
module.exports = (config) =>
  withAndroidManifest(config, (cfg) => {
    const { manifest } = cfg.modResults;
    manifest.$['xmlns:tools'] = 'http://schemas.android.com/tools';
    const app = manifest.application[0];
    app.service = (app.service ?? []).filter((s) => s.$['android:name'] !== SERVICE);
    app.service.push({ $: { 'android:name': SERVICE, 'tools:node': 'remove' } });
    return cfg;
  });
