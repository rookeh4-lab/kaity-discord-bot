import { REST, Routes } from 'discord.js';
import { buildSlashCommands } from './commands/definitions.js';
import { loadBotConfig } from './config.js';

async function deploy() {
  const config = loadBotConfig(process.env);
  const rest = new REST({ version: '10' }).setToken(config.discordToken);
  const commands = buildSlashCommands();

  await rest.put(Routes.applicationGuildCommands(config.discordClientId, config.discordGuildId), {
    body: commands,
  });

  console.log(`Registered ${commands.length} Kaity Client slash commands for guild ${config.discordGuildId}`);
}

deploy().catch((err) => {
  console.error('Failed to deploy Discord commands:', err instanceof Error ? err.message : err);
  process.exit(1);
});
