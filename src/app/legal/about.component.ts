import { Component, inject, input, signal, OnInit, ChangeDetectionStrategy } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { version } from '../../../package.json';
import { UiIconComponent } from '../ui-icon.component';

export type AboutSection = 'about' | 'changelog' | 'privacy' | 'licenses';
interface Release { version: string; changes: string[] }

@Component({
  selector: 'app-about',
  imports: [UiIconComponent],
  templateUrl: './about.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './about.component.css',
})
export class AboutComponent implements OnInit {
  readonly version = version;
  readonly sections = [
    { key: 'about', title: 'About', icon: 'info' },
    { key: 'changelog', title: 'Changelog', icon: 'book' },
    { key: 'privacy', title: 'Privacy', icon: 'lock' },
    { key: 'licenses', title: 'Licenses', icon: 'file' },
  ] as const;
  readonly initial = input<AboutSection>();
  readonly section = signal<AboutSection>('about');
  private readonly route = inject(ActivatedRoute);
  readonly releases = signal<Release[] | null>(null);
  readonly notices = signal<string | null>(null);

  ngOnInit() {
    const requested = this.initial() ?? this.route.snapshot.queryParamMap.get('section');
    this.section.set(this.sections.find(item => item.key === requested)?.key ?? 'about');
    fetch('changelog.json?v=' + version)
      .then(response => response.ok ? response.json() : [])
      .then(data => this.releases.set(Array.isArray(data) ? data : []))
      .catch(() => this.releases.set([]));
  }

  readNotices(open: boolean) {
    if (!open || this.notices()) return;
    fetch('third-party-notices.txt?v=' + version)
      .then(response => response.ok ? response.text() : '')
      .then(text => this.notices.set(text))
      .catch(() => this.notices.set(''));
  }
}
