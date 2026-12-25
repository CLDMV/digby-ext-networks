CREATE TABLE `networks__run` (
	`id` text PRIMARY KEY,
	`driver` text NOT NULL,
	`part` text NOT NULL,
	`tried` text,
	`complete` text,
	`state` text,
	`reason` text,
	`tries` integer NOT NULL,
	`wait` text,
	`shrunk` text
);
--> statement-breakpoint
CREATE TABLE `networks__sighting` (
	`id` text PRIMARY KEY,
	`driver` text NOT NULL,
	`part` text NOT NULL,
	`external` text NOT NULL,
	`row` text NOT NULL,
	`first` text NOT NULL,
	`last` text NOT NULL,
	`gone` text,
	`missing` text
);
--> statement-breakpoint
CREATE TABLE `networks__source` (
	`id` text PRIMARY KEY,
	`driver` text NOT NULL,
	`kind` text NOT NULL,
	`source` text,
	`other` text,
	`since` text
);
--> statement-breakpoint
CREATE UNIQUE INDEX `networks__run_key` ON `networks__run` (`driver`,`part`);--> statement-breakpoint
CREATE UNIQUE INDEX `networks__sighting_key` ON `networks__sighting` (`driver`,`part`,`external`);--> statement-breakpoint
CREATE UNIQUE INDEX `networks__source_key` ON `networks__source` (`driver`);