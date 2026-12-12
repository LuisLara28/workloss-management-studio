import type { Migration } from '../migrator';
import { migration001 } from './001_initial';
import { migration002 } from './002_import_journal';
import { migration003 } from './003_targets_and_report_fields';
import { migration004 } from './004_review_fixes';
import { migration005 } from './005_bake_links';
import { migration006 } from './006_defect_pending';
import { migration007 } from './007_one_digit_file_dates';
import { migration008 } from './008_action_follow_up';

import { migration009 } from './009_personnel';
import { migration010 } from './010_defect_classification';
import { migration011 } from './011_productivity_engine';

import { migration012 } from './012_source_reconciliation';
import { migration013 } from './013_cognos_summaries';
import { migration014 } from './014_master_lifecycle';
import { migration015 } from './015_downtime_classification';
import { migration016 } from './016_oee_settings';
import { migration017 } from './017_tbp_investigations';
import { migration018 } from './018_evidence';
import { migration019 } from './019_ai_log';

export const MIGRATIONS: Migration[] = [migration001, migration002, migration003, migration004, migration005, migration006, migration007, migration008, migration009, migration010, migration011, migration012, migration013, migration014, migration015, migration016, migration017, migration018, migration019];
