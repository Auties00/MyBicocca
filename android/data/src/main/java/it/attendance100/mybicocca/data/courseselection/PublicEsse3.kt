package it.attendance100.mybicocca.data.courseselection

import it.attendance100.mybicocca.data.remote.esse3.api.Esse3Api

/**
 * Esse3 with no credential, for what it shows anyone: the public offer and the logistics of any
 * programme. Reading them here keeps a folder of another programme off the student's own
 * allowance of 60 computed answers a minute.
 */
class PublicEsse3(val api: Esse3Api)
