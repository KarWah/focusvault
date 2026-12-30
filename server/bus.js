// In-process change notifications. db.js emits after every todo/event write so that
// integrations (e.g. Google Calendar sync) can react without the routes knowing about them.
//   bus.on('change', ({ kind: 'todo'|'event', action: 'create'|'update'|'delete', id, item, source }) => …)
// `source` is 'local' for changes made through the API and e.g. 'google' for changes applied
// by the sync itself (so it can ignore its own echoes).
const { EventEmitter } = require('events');
const bus = new EventEmitter();
bus.setMaxListeners(20);
module.exports = bus;
