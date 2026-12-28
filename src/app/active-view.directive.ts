import { Directive, EmbeddedViewRef, inject, Input, TemplateRef, ViewContainerRef } from '@angular/core';

/** Create the view on first use and keep its DOM and local state while checks are paused. */
@Directive({ selector: '[appActiveView]' })
export class ActiveViewDirective {
  private readonly template = inject(TemplateRef<unknown>);
  private readonly container = inject(ViewContainerRef);
  private view?: EmbeddedViewRef<unknown>;

  @Input({ required: true }) set appActiveView(active: boolean) {
    if (!active) {
      this.view?.detach();
    } else if (this.view) {
      this.view.reattach();
      this.view.markForCheck();
    } else {
      this.view = this.container.createEmbeddedView(this.template);
    }
  }
}
