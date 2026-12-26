// jsdom lacks the two modal methods used by our components. Leave native implementations intact.
const dialog = HTMLDialogElement.prototype;
dialog.showModal ??= function () { this.open = true; };
dialog.close ??= function (value?: string) {
  if (!this.open) return;
  if (value !== undefined) this.returnValue = value;
  this.open = false;
  this.dispatchEvent(new Event('close'));
};
