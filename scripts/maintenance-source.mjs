// Inputs for developer tools only. Never copy these values into a site build.
export const repositoryPath = process.env.ALLY_CONTENT_REPOSITORY ?? '';
if (!/^[a-z\d-]+\/[a-z\d._-]+$/i.test(repositoryPath) || /\/\.{1,2}$/.test(repositoryPath)) {
  throw new Error('Set ALLY_CONTENT_REPOSITORY to an authorized GitHub owner/repository.');
}
const [owner, repository] = repositoryPath.split('/');
export const maintenanceSource = { owner, repository, branch: 'main', directory: 'data' };
