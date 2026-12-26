import { Component, OnDestroy, OnInit, computed, inject, signal, ChangeDetectionStrategy } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { UiIconComponent } from '../ui-icon.component';
import { LibraryNavigationComponent } from '../library-navigation.component';
import { ContentImportService } from './content-import.service';
import { ContentImportStatusComponent } from './content-import-status.component';
import { sourceIdentity, SupplementProfile } from './content.model';
import { installedSupplementLink, SupplementLink, supplementLinkKey } from './game-data-settings';

@Component({
  selector: 'app-content-import',
  imports: [LibraryNavigationComponent, UiIconComponent, FormsModule, RouterLink, ContentImportStatusComponent],
  styleUrls: ['../editor/editor.css', './content-import.component.css'],
  changeDetection: ChangeDetectionStrategy.Eager,
  templateUrl: './content-import.component.html',
})
export class ContentImportComponent implements OnInit, OnDestroy {
  private readonly imports = inject(ContentImportService);
  readonly supplementInputs = this.imports.supplementInputs;
  readonly supplementSections: { profile: SupplementProfile; id: string; title: string; description: string }[] = [
    { profile: 'brew', id: 'homebrew-library', title: 'Homebrew', description: 'Add individual 5etools homebrew JSON files from your device or a URL.' },
    { profile: 'ua', id: 'prerelease-library', title: 'Prerelease', description: 'Add 5etools playtest JSON files, including Unearthed Arcana, from your device or a URL.' },
  ];
  installedFiles(profile: SupplementProfile) {
    return (this.revision()?.homebrewFiles ?? []).filter(file => (file.profile ?? 'brew') === profile);
  }
  get canSyncGameData() { return this.imports.canSyncGameData; }
  private readonly accountLinks = computed(() => this.imports.accountGameData()?.supplements ?? []);
  private readonly accountLinkKeys = computed(() => new Set(this.accountLinks().map(supplementLinkKey)));
  private readonly uninstalledLinks = computed(() => this.accountLinks()
    .filter(link => !this.imports.hasLocalSupplement(link)));
  readonly installedSupplementLink = installedSupplementLink;
  isSavedToAccount(link: SupplementLink) { return this.accountLinkKeys().has(supplementLinkKey(link)); }
  savedLinks(profile: SupplementProfile) { return this.uninstalledLinks().filter(link => link.profile === profile); }
  readonly saveGameDataSettings = this.imports.saveGameDataSettings.bind(this.imports);
  readonly forgetSupplement = this.imports.forgetSupplement.bind(this.imports);
  readonly saveSupplement = this.imports.saveSupplement.bind(this.imports);
  readonly importSavedSupplement = this.imports.importSavedSupplement.bind(this.imports);

  readonly busy = this.imports.busy;
  readonly importing = this.imports.importing;
  readonly message = this.imports.message;
  readonly updateMessage = this.imports.updateMessage;
  readonly checkingRules = this.imports.checkingRules;
  readonly checkingHomebrewFiles = this.imports.checkingHomebrewFiles;
  readonly homebrewMessages = this.imports.homebrewMessages;
  readonly progress = this.imports.progress;
  readonly revision = this.imports.revision;
  readonly diagnostics = this.imports.diagnostics;
  readonly hasImportErrors = this.imports.hasImportErrors;
  readonly diagnosticGroups = this.imports.diagnosticGroups;
  readonly phaseLabel = this.imports.phaseLabel.bind(this.imports);
  readonly cachedRevisions = this.imports.cachedRevisions;
  readonly storage = this.imports.storage;
  readonly removal = this.imports.removal;
  get source() { return this.imports.source; }
  set source(value: ContentImportService['source']) { this.imports.source = value; }
  isSelectedLibraryInstalled(): boolean {
    const installed = this.revision();
    return !!installed && sourceIdentity(this.source) === installed.sourceIdentity && this.source.branch === installed.source.branch;
  }
  get homebrewUrl() { return this.imports.homebrewUrl; }
  set homebrewUrl(value: string) { this.imports.homebrewUrl = value; }
  get homebrewFile() { return this.imports.homebrewFile; }
  set homebrewFile(value: File | undefined) { this.imports.homebrewFile = value; }

  readonly check = this.imports.check.bind(this.imports);
  readonly start = this.imports.start.bind(this.imports);
  readonly chooseHomebrew = this.imports.chooseHomebrew.bind(this.imports);
  readonly removeHomebrew = this.imports.removeHomebrew.bind(this.imports);
  readonly checkHomebrew = this.imports.checkHomebrew.bind(this.imports);
  readonly refreshHomebrew = this.imports.refreshHomebrew.bind(this.imports);
  readonly startHomebrew = this.imports.startHomebrew.bind(this.imports);
  readonly refreshStorage = this.imports.refreshStorage.bind(this.imports);
  readonly removeRevision = this.imports.removeRevision.bind(this.imports);
  readonly mb = this.imports.mb.bind(this.imports);

  readonly loadingDefault = this.imports.loadingDefault;
  readonly showRepositoryForm = signal(false);
  async ngOnInit(): Promise<void> {
    await this.imports.prepareRepository();
    this.showRepositoryForm.set(!this.source.owner || !this.source.repository);
  }
  ngOnDestroy(): void { this.imports.cancelUpdateChecks(); }
}
