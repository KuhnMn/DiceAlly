import { Directive, EmbeddedViewRef, inject, Input, TemplateRef, ViewContainerRef } from '@angular/core';

/** Create a page on first visit. Keep its DOM and local state, but pause checks while hidden. */
@Directive({ selector: '[appActiveSheetPage]' })
export class ActiveSheetPageDirective {
  private readonly template = inject(TemplateRef<unknown>);
  private readonly container = inject(ViewContainerRef);
  private view?: EmbeddedViewRef<unknown>;

  @Input({ required: true }) set appActiveSheetPage(active: boolean) {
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
