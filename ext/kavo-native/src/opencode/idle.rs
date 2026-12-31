use super::worker::Job;
use std::sync::Mutex;
use tokio::sync::oneshot;

struct Slot<T> {
    pressured: bool,
    owner: Option<oneshot::Sender<T>>,
}

impl<T> Slot<T> {
    const fn new() -> Self {
        Self {
            pressured: false,
            owner: None,
        }
    }

    fn reserve(&mut self) -> oneshot::Receiver<T> {
        let (tx, rx) = oneshot::channel();
        if !self.pressured {
            self.owner = Some(tx);
        }
        rx
    }

    fn claim(&mut self, job: T) -> Option<T> {
        match self.owner.take() {
            Some(owner) => owner.send(job).err(),
            None => Some(job),
        }
    }

    #[cfg(any(test, target_os = "macos"))]
    fn set_pressure(&mut self, pressured: bool) {
        self.pressured = pressured;
        if pressured {
            self.owner = None;
        }
    }
}

static SLOT: Mutex<Slot<Box<Job>>> = Mutex::new(Slot::new());

pub(super) fn reserve() -> oneshot::Receiver<Box<Job>> {
    #[cfg(target_os = "macos")]
    std::sync::LazyLock::force(&macos::PRESSURE);
    SLOT.lock().unwrap_or_else(|e| e.into_inner()).reserve()
}

pub(super) fn claim(job: Box<Job>) -> Option<Box<Job>> {
    SLOT.lock().unwrap_or_else(|e| e.into_inner()).claim(job)
}

pub(super) fn release() {
    SLOT.lock().unwrap_or_else(|e| e.into_inner()).owner = None;
}

pub(super) fn footprint(pid: Option<u32>) -> Option<u64> {
    #[cfg(target_os = "macos")]
    {
        let mut usage = std::mem::MaybeUninit::<libc::rusage_info_v0>::uninit();
        let result = unsafe {
            libc::proc_pid_rusage(
                pid?.try_into().ok()?,
                libc::RUSAGE_INFO_V0,
                usage.as_mut_ptr().cast(),
            )
        };
        (result == 0).then(|| unsafe { usage.assume_init().ri_phys_footprint })
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = pid;
        None
    }
}

#[cfg(target_os = "macos")]
mod macos {
    use super::SLOT;
    use dispatch2::{
        _dispatch_source_type_memorypressure, DispatchObject, DispatchRetained, DispatchSource,
        dispatch_source_memorypressure_flags_t as Level,
    };
    use std::{ffi::c_void, sync::LazyLock};

    const ELEVATED: usize = (Level::DISPATCH_MEMORYPRESSURE_WARN.0
        | Level::DISPATCH_MEMORYPRESSURE_CRITICAL.0) as usize;

    pub(super) static PRESSURE: LazyLock<DispatchRetained<DispatchSource>> = LazyLock::new(|| {
        let source = unsafe {
            DispatchSource::new(
                (&raw const _dispatch_source_type_memorypressure).cast_mut(),
                0,
                ELEVATED | Level::DISPATCH_MEMORYPRESSURE_NORMAL.0 as usize,
                None,
            )
        };
        source.set_event_handler_f(changed);
        source.activate();
        source
    });

    extern "C" fn changed(_: *mut c_void) {
        let pressured = PRESSURE.data() & ELEVATED != 0;
        SLOT.lock()
            .unwrap_or_else(|e| e.into_inner())
            .set_pressure(pressured);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use oneshot::error::TryRecvError::{Closed, Empty};

    #[cfg(target_os = "macos")]
    #[test]
    fn physical_footprint_requires_a_live_process() {
        assert!(footprint(Some(std::process::id())).is_some_and(|bytes| bytes > 0));
        assert_eq!(footprint(None), None);
    }

    #[test]
    fn only_the_latest_idle_connection_stays_warm() {
        let mut slot = Slot::<()>::new();
        let mut first = slot.reserve();
        let mut second = slot.reserve();
        assert_eq!(first.try_recv(), Err(Closed));
        assert_eq!(second.try_recv(), Err(Empty));
    }

    #[test]
    fn claimed_work_is_exclusive_and_survives_pressure() {
        let mut slot = Slot::new();
        let mut rx = slot.reserve();
        assert_eq!(slot.claim(1), None);
        assert_eq!(slot.claim(2), Some(2));
        slot.set_pressure(true);
        assert_eq!(rx.try_recv(), Ok(1));
        slot.set_pressure(false);
        drop(slot.reserve());
        assert_eq!(slot.claim(3), Some(3));
    }

    #[test]
    fn pressure_evicts_idle_connections_and_blocks_reuse_until_normal() {
        let mut slot = Slot::<()>::new();
        let mut idle = slot.reserve();
        slot.set_pressure(true);
        assert_eq!(idle.try_recv(), Err(Closed));
        assert_eq!(slot.reserve().try_recv(), Err(Closed));
        slot.set_pressure(false);
        assert_eq!(slot.reserve().try_recv(), Err(Empty));
    }
}
